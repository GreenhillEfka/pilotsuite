"""Exercise the actual native command handlers in an isolated policy fixture."""
import ast
import asyncio
from pathlib import Path
from types import SimpleNamespace
import unittest

SOURCE = Path(__file__).resolve().parents[2] / "custom_components/pilotsuite_single_action/native.py"


class Connection:
    refresh_token_id = "fresh-token"

    def send_result(self, _, body):
        self.result = body

    def send_error(self, _, code, text):
        self.result = {"error": code, "text": text}


class TestGrantReview(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        module = ast.parse(SOURCE.read_text())
        register = next(n for n in module.body if isinstance(n, ast.AsyncFunctionDef) and n.name == "register")
        names = {"self_admin", "review_grants", "confirm_grants"}
        handlers = [n for n in register.body if isinstance(n, ast.AsyncFunctionDef) and n.name in names]
        self.assertEqual(len(handlers), 3)
        for node in handlers:
            node.decorator_list = []
        actor = SimpleNamespace(id="admin", is_admin=True)
        self.actor = actor
        self.keys = (("admin", "binary_sensor.first", "light1", "turn_on", "revision"),
                     ("admin", "binary_sensor.first", "light1", "turn_off", "revision"))
        self.rows = {k: {"anchor": k[1], "action": k[3]} for k in self.keys}
        self.t, self.epoch, self.writes = 0, 0, []
        self.rollbacks=[]
        self.drift_after_insert=False
        async def principal(connection):
            return self.actor
        async def run(fn, *args):
            return fn(*args)
        def grant(keys, epoch):
            if epoch != self.epoch:
                return None
            self.writes.append(keys)
            self.epoch += 1
            if self.drift_after_insert:self.actor.is_admin=False
            return self.epoch
        def discard(keys,epoch):
            if epoch!=self.epoch:return None
            self.rollbacks.append(keys)
            self.epoch+=1
            return self.epoch
        source = SimpleNamespace(_guard=asyncio.Lock(), _principal=principal, _active=lambda: True,
                                 _ledger=SimpleNamespace(grant_snapshot=lambda keys: (self.epoch, frozenset()),
                                                         grant_batch=grant,discard_batch=discard))
        self.env = {"source": source, "hass": SimpleNamespace(async_add_executor_job=run), "peer": None,
                    "grant_plans": {}, "monotonic": lambda: self.t, "token_urlsafe": lambda n: str(self.t).zfill(32),
                    "ordinary_grant_rows": lambda *args: self.rows, "asyncio":asyncio}
        exec(compile(ast.Module(handlers, type_ignores=[]), str(SOURCE), "exec"), self.env)
        self.connection = Connection()

    async def review(self, anchors=None):
        await self.env["review_grants"](None, self.connection, {"id": 1, "anchors": anchors or ["binary_sensor.first"]})
        return self.connection.result

    async def confirm(self, token, connection=None):
        connection = connection or self.connection
        await self.env["confirm_grants"](None, connection, {"id": 2, "proof": token})
        return connection.result

    async def test_exact_scope_same_connection_and_one_shot(self):
        plan = await self.review()
        self.assertEqual(len(plan["rows"]), 2)
        self.assertFalse(self.writes)
        self.assertEqual((await self.confirm(plan["proof"], Connection()))["error"], "unavailable")
        self.assertEqual((await self.confirm(plan["proof"]))["status"], "granted")
        self.assertEqual(set(self.writes[0]), set(self.keys))
        self.assertEqual((await self.confirm(plan["proof"]))["error"], "unavailable")

    async def test_policy_epoch_and_binding_change_invalidate_review(self):
        plan = await self.review()
        self.epoch += 1  # stop/revoke
        self.assertEqual((await self.confirm(plan["proof"]))["error"], "changed")
        plan = await self.review()
        self.rows = {self.keys[0]: self.rows[self.keys[0]]}
        self.assertEqual((await self.confirm(plan["proof"]))["error"], "changed")
        self.assertFalse(self.writes)

    async def test_expiry_duplicate_anchors_and_non_admin_denied(self):
        self.assertEqual((await self.review(["binary_sensor.first"] * 2))["error"], "unavailable")
        plan = await self.review()
        self.t = 60
        self.assertEqual((await self.confirm(plan["proof"]))["error"], "changed")
        self.actor.is_admin = False
        self.assertEqual((await self.review())["error"], "unavailable")
        self.assertFalse(self.writes)

    async def test_authority_change_during_write_discards_exact_new_batch(self):
        plan = await self.review()
        self.drift_after_insert=True
        self.assertEqual((await self.confirm(plan['proof']))['error'],'changed')
        self.assertEqual(self.rollbacks,self.writes)
        self.assertEqual(set(self.rollbacks[0]),set(self.keys))
