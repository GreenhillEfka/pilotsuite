"""Pure local transport-boundary checks. No sockets, native fixtures or product."""
import json
import unittest

from stage2_app_worker import ReadBoundary, local_fixture_url


class Socket:
    def __init__(self):
        self.sent=[]
        self.received=[]
    def send(self,data):self.sent.append(json.loads(data))
    def recv(self,**kwargs):return json.dumps(self.received.pop(0))


class BoundaryTests(unittest.TestCase):
    def setUp(self):
        self.socket=Socket();self.trace=[];self.handshake=[];self.forbidden=[]
        self.guard=ReadBoundary(self.socket,"fictional",self.trace,self.handshake,
                                self.forbidden,{"sensor.test"},{"automation.test"})
        self.socket.received=[{"type":"auth_required"},{"type":"auth_ok","ha_version":"2026.12.3"}]
        self.guard.recv()
        self.guard.send('{"type":"auth","access_token":"fictional"}')
        self.guard.recv()

    def send(self,**msg):self.guard.send(json.dumps(msg))

    def test_allowed_request_unchanged_token_not_recorded(self):
        request={"id":1,"type":"automation/config","entity_id":"automation.test"}
        response={"id":1,"type":"result","success":True,"result":{"config":{}}}
        self.send(**request);self.socket.received.append(response)
        self.assertEqual(json.loads(self.guard.recv()),response)
        self.assertEqual(self.socket.sent[-1],request)
        self.assertEqual(self.trace,[{"channel":"ws","request":request,"response":response}])
        self.assertEqual(self.handshake,["auth_required","auth","auth_ok"])
        self.assertNotIn("fictional",repr(self.trace)+repr(self.handshake))
        self.guard.complete()

    def test_no_write_or_preview_commands_forwarded(self):
        for kind in ("call_service","group/start_preview","config/entity_registry/update","config_entries/flow"):
            with self.subTest(kind=kind), self.assertRaises(AssertionError):
                self.send(id=1,type=kind)
        self.assertEqual(len(self.socket.sent),1)
        self.assertEqual(len(self.forbidden),4)

    def test_foreign_read_targets_not_forwarded(self):
        for request in ({"id":1,"type":"automation/config","entity_id":"automation.other"},
                        {"id":2,"type":"config/entity_registry/get_entries","entity_ids":["sensor.other"]}):
            with self.assertRaises(AssertionError):self.send(**request)
        self.assertEqual(len(self.socket.sent),1)

    def test_unmatched_reply_rejected(self):
        self.send(id=1,type="get_states")
        self.socket.received.append({"id":2,"type":"result","success":True,"result":[]})
        with self.assertRaises(AssertionError):self.guard.recv()

    def test_unfinished_request_rejected(self):
        self.send(id=1,type="get_states")
        with self.assertRaises(AssertionError):self.guard.complete()

    def test_loopback_fixture_route_only(self):
        self.assertEqual(local_fixture_url("ws://127.0.0.1:23456/api/websocket"),
                         "ws://127.0.0.1:23456/api/websocket")
        for value in ("ws://192.0.2.1:23456/api/websocket","wss://127.0.0.1:23456/api/websocket",
                      "ws://127.0.0.1:23456/api/other","ws://127.0.0.1:23456/api/websocket?key=1",
                      "ws://user@127.0.0.1:23456/api/websocket"):
            with self.subTest(value=value), self.assertRaises(AssertionError):local_fixture_url(value)


if __name__=="__main__":unittest.main()
