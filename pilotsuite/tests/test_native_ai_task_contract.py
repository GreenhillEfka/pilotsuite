"""Pure contract tests, no HA instance, model or external endpoint."""
import asyncio
from dataclasses import replace
import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("native_ai_task_contract", ROOT / "custom_components" /
                                             "pilotsuite_single_action" / "native_ai_task_contract.py")
contract = importlib.util.module_from_spec(SPEC)
with patch.dict(sys.modules, {SPEC.name: contract}):
    SPEC.loader.exec_module(contract)


class TaskContract(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        c = contract
        self.provider = c.ProviderIdentity("ai_task.fixture_a", "registry-a", "config-a", "fixture_integration", "1"*64, True)
        self.other = replace(self.provider, entity_id="ai_task.fixture_b", registry_id="registry-b")
        self.binding = c.ApprovedBinding("actor", "ai_task.pilotsuite_fixture", self.provider, "generation-a")
        self.current = self.binding
        self.calls = []
        self.fields = (c.Field("title", "string"), c.Field("count", "integer"), c.Field("probability", "number"), c.Field("ready", "boolean"))
        self.data = {"title": "Fixture", "count": 2, "probability": 0.5, "ready": True}
        self.task = c.DataTask("Explicit synthetic user request", self.fields)

    async def invoke(self, provider, request):
        self.calls.append((provider, request))
        return contract.ProviderReply(provider, dict(self.data))

    async def run_task(self, binding=None, task=None, invoke=None):
        return await contract.generate_bound_data(self.binding if binding is None else binding,
            self.task if task is None else task, current=lambda: self.current,
            invoke=self.invoke if invoke is None else invoke)

    async def test_exact_provider_and_explicit_payload_only(self):
        data = await self.run_task()
        self.assertEqual(data, self.data)
        self.assertIsNot(data, self.data)
        self.assertEqual(self.calls, [(self.provider, contract.ProviderRequest(self.task.instructions, self.fields))])
        self.assertEqual(set(self.calls[0][1].__slots__), {"instructions", "fields"})
        async def text(provider, request):
            self.assertIsNone(request.fields)
            self.assertEqual(request.instructions, "Synthetic text")
            return contract.ProviderReply(provider, "One answer")
        self.assertEqual(await self.run_task(task=contract.DataTask("Synthetic text"), invoke=text), "One answer")

    async def test_refused_binding_and_unsupported_tools_never_invoke(self):
        for binding in [replace(self.binding, provider=self.other), replace(self.binding, actor="other"),
                        replace(self.binding, generation="other"), replace(self.binding, provider=replace(self.provider, reviewed_data_only=False)),
                        replace(self.binding, provider=replace(self.provider, entity_id=self.binding.pilot_entity)),
                        replace(self.binding, provider=replace(self.provider, integration="pilotsuite_single_action")),
                        replace(self.binding, provider=replace(self.provider, revision="not-a-digest"))]:
            self.current = binding if binding.provider.entity_id == self.binding.pilot_entity or binding.provider.integration == "pilotsuite_single_action" or not binding.provider.reviewed_data_only or binding.provider.revision == "not-a-digest" else self.binding
            with self.assertRaises(contract.TaskUnavailable):
                await self.run_task(binding=binding)
        self.current = self.binding
        for task in [replace(self.task, attachments=("file",)), replace(self.task, llm_api=object()),
                     replace(self.task, instructions=""), replace(self.task, instructions="x"*4097),
                     replace(self.task, fields=(contract.Field("title", "object"),)),
                     replace(self.task, fields=(self.fields[0], self.fields[0])), replace(self.task, fields=())]:
            with self.assertRaises(contract.TaskUnavailable):
                await self.run_task(task=task)
        self.assertEqual(self.calls, [])

    async def test_stale_reply_and_wrong_identity_do_not_fallback(self):
        for change in (None, replace(self.binding, generation="changed"), replace(self.binding, provider=self.other)):
            self.current = self.binding
            async def stale(provider, request):
                self.calls.append((provider, request))
                self.current = change
                return contract.ProviderReply(provider, self.data)
            with self.assertRaises(contract.TaskUnavailable):
                await self.run_task(invoke=stale)
        self.current = self.binding
        async def wrong(provider, request):
            self.calls.append((provider, request))
            return contract.ProviderReply(self.other, self.data)
        with self.assertRaises(contract.TaskUnavailable):
            await self.run_task(invoke=wrong)
        self.assertEqual(len(self.calls), 4)
        self.assertTrue(all(call[0] == self.provider for call in self.calls))

    async def test_schema_refuses_extra_missing_coerced_and_nonfinite_data(self):
        for data in [self.data | {"extra": True}, {"title": "missing"}, self.data | {"count": True},
                     self.data | {"count": "2"}, self.data | {"probability": float("nan")},
                     self.data | {"probability": True}, self.data | {"title": "a"*2049},
                     self.data | {"ready": 1}, "not an object"]:
            async def malformed(provider, request):
                self.calls.append((provider, request))
                return contract.ProviderReply(provider, data)
            with self.assertRaisesRegex(contract.TaskUnavailable, "^task unavailable$"):
                await self.run_task(invoke=malformed)
        self.assertEqual(len(self.calls), 9)

    async def test_provider_failure_never_discloses_payload_or_retries(self):
        async def failed(provider, request):
            self.calls.append((provider, request))
            raise contract.TaskUnavailable("private provider message")
        with self.assertRaisesRegex(contract.TaskUnavailable, "^task unavailable$"):
            await self.run_task(invoke=failed)
        self.assertEqual(len(self.calls), 1)

    async def test_cancellation_not_retried(self):
        async def cancelled(provider, request):
            self.calls.append((provider, request))
            raise asyncio.CancelledError()
        with self.assertRaises(asyncio.CancelledError):
            await self.run_task(invoke=cancelled)
        self.assertEqual(len(self.calls), 1)
