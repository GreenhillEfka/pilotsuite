"""Bounded text transport tests with inert provider and ordinary actor stubs."""

import asyncio
import importlib
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from test_native_styx_agent_registry import package, resolver


with patch.dict(sys.modules, {package.__name__: package, resolver.__name__: resolver}):
    sessions = importlib.import_module(package.__name__ + ".native_styx_text_session")


class StyxTextSessionTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.connection = object()
        self.actor = SimpleNamespace(id="owner")
        self.current_time = 100
        self.called = []
        self.resolved = resolver.Selection("conversation.fixture", "ollama", "Fixture", (object(),))
        self.workspace = sessions.StyxTextSessions(clock=lambda: self.current_time)
        self.catalogue = self.workspace.open(self.connection, self.actor.id, [self.resolved])

    async def prompt(self, **overrides):
        async def authorize(_connection):
            return self.actor

        async def fake_provider(*args):
            self.called.append(args)
            return "Test response"

        options = dict(connection=self.connection, actor_id="owner", catalogue=self.catalogue["catalogue"],
                       provider="ollama", agent="conversation.fixture", request_id="controlled-request-1234",
                       text="Explicit test", confirmed=True, authorize=authorize,
                       resolve=lambda actor, agent: self.resolved, send_text=fake_provider)
        return await self.workspace.send(**(options | overrides))

    async def test_exact_intent_only_no_repeat_no_fallback(self):
        self.assertEqual(self.catalogue["choices"], [{"id": "conversation.fixture", "provider": "ollama", "name": "Fixture"}])
        self.assertEqual(self.called, [])
        self.assertEqual(await self.prompt(), {"text": "Test response"})
        with self.assertRaises(sessions.ChatUnavailable):
            await self.prompt()
        self.assertEqual(self.called, [(self.connection, self.actor, "conversation.fixture", "Explicit test")])

    async def test_nonconsent_mismatched_scope_and_expiry_never_call(self):
        for change in ({"confirmed": False}, {"provider": "openai_conversation"}, {"connection": object()},
                       {"actor_id": "somebody_else"}, {"agent": "conversation.default"}, {"text": " "}):
            with self.subTest(change=change), self.assertRaises(sessions.ChatUnavailable):
                await self.prompt(**change)
        self.current_time += 301
        with self.assertRaises(sessions.ChatUnavailable):
            await self.prompt()
        self.assertEqual(self.called, [])

    async def test_revoked_scope_never_calls(self):
        self.resolved = resolver.Selection("conversation.fixture", "ollama", "Changed", (object(),))
        with self.assertRaises(sessions.ChatUnavailable):
            await self.prompt()
        self.assertEqual(self.called, [])

    async def test_pending_dispatch_produces_no_second_call_or_new_catalogue(self):
        entered, let_return = asyncio.Event(), asyncio.Event()

        async def slow_provider(*args):
            self.called.append(args)
            entered.set()
            await let_return.wait()
            return "First response"

        task = asyncio.create_task(self.prompt(send_text=slow_provider))
        await entered.wait()
        try:
            with self.assertRaises(sessions.ChatUnavailable):
                await self.prompt(request_id="second-request-12345")
            self.current_time += 301
            self.assertIsNone(self.workspace.open(self.connection, self.actor.id, [self.resolved]))
            self.assertEqual(len(self.called), 1)
        finally:
            let_return.set()
            await task
