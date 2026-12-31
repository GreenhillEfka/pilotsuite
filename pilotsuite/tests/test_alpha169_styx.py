"""No external model, network, or HA instance. Exercise the real request builder."""
import json
import sys
from pathlib import Path
import unittest
from unittest.mock import patch, AsyncMock, MagicMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import styx_chat as chat


class ProviderTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.local = dict(styx_chat_provider="ollama_local",styx_ollama_model="demo",
                          styx_ollama_origin="http://192.168.2.5:11434")
        self.secret = "synthetic-provider-value"
        self.cloud = dict(styx_chat_provider="ollama_cloud",styx_ollama_cloud_model="demo",
                          styx_ollama_cloud_key=self.secret)
        self.messages=[dict(role="user",content="Nur Testwerte")]
        self.good=dict(model="demo",done=True,message=dict(role="assistant",content="Testwert"))

    async def test_no_implicit_remote(self):
        for bad in [dict(styx_ollama_model="demo:cloud"),
                    dict(styx_ollama_origin="http://ollama.com"),
                    dict(styx_ollama_origin="https://mybox.local/chat"),
                    dict(styx_ollama_origin="https://mybox.local?model=other"),
                    dict(styx_ollama_api_key=self.secret)]:
            self.assertFalse(chat.Styx(self.local|bad).ready)
        self.assertFalse(chat.Styx(self.cloud|dict(styx_chat_fallback="ollama_cloud")).ready)
        self.assertFalse(chat.Styx(self.cloud|dict(styx_chat_fallback="hermes")).ready)
        self.assertFalse(chat.Styx(self.cloud|dict(styx_chat_provider="hermes",
                         styx_hermes_api_key=self.secret,styx_chat_fallback="ollama_cloud")).ready)
        for origin in ("http://192.168.0.7:11434","https://ollama.local:11434",
                       "http://[fd00::1234]:11434"):
            self.assertTrue(chat.Styx(self.local|dict(styx_ollama_origin=origin)).ready)

    async def test_same_current_message_local_or_cloud(self):
        for opts,url,key in [
            (self.local,"http://192.168.2.5:11434/api/chat",None),
            (self.local|dict(styx_ollama_origin="https://mybox.local",styx_ollama_api_key=self.secret),
             "https://mybox.local/api/chat",self.secret),
            (self.cloud,"https://ollama.com/api/chat",self.secret)]:
            async def chunks(_):
                yield json.dumps(self.good).encode()
            with patch.object(chat,"TCPConnector"), patch.object(chat,"ClientSession") as session:
                post=session.return_value.__aenter__.return_value.post=MagicMock()
                response=post.return_value.__aenter__.return_value
                response.status=200
                response.content_type="application/json"
                response.headers={}
                response.content.iter_chunked=chunks
                target=chat.Styx(opts).targets[0]
                self.assertEqual(await chat.ollama_answer(target,self.messages),"Testwert")
                self.assertEqual(post.call_count,1)
                args,kw=post.call_args
                self.assertEqual(args,(url,))
                self.assertEqual(kw["json"]["messages"],self.messages)
                self.assertEqual(kw["json"]["model"],"demo")
                self.assertNotIn(self.secret,str(kw["json"]))
                self.assertEqual(kw["headers"].get("Authorization"),"Bearer "+key if key else None)
                self.assertIs(kw["allow_redirects"],False)
                self.assertIs(session.call_args.kwargs["trust_env"],False)

    async def test_local_address_scope(self):
        resolver=chat.PrivateResolver()
        with patch.object(chat.ThreadedResolver,"resolve",new_callable=AsyncMock) as resolve:
            resolve.return_value=[{"host":"192.168.0.11"}]
            self.assertEqual(await resolver.resolve("box.local"),resolve.return_value)
            resolve.return_value.append({"host":"203.0.113.5"})
            with self.assertRaises(OSError):
                await resolver.resolve("box.local")

    async def test_unfinished_or_wrong_reply_rejected(self):
        target=chat.Styx(self.cloud).targets[0]
        for item in [dict(done=False),dict(error="unavailable"),dict(done_reason="length"),
                     dict(model="different"),dict(message={"role":"assistant","content":self.secret}),
                     dict(message={"role":"assistant","content":"empty","tool_calls":[{}]})]:
            with self.assertRaises(ValueError):
                chat._text(self.good|item,target)
