import unittest

from pilotsuite.core.sonos_join_evidence import JoinTopology, join_topology, review_join_followup, transport_evidence


class HAStructuredError(Exception):
    translation_domain = 'sonos'
    translation_key = 'upnp_call_failed'
    translation_placeholders = {'target':'Synthetic speaker','error_code':'806','error':'private'}


class JoinEvidenceTest(unittest.TestCase):
    def setUp(self):
        self.leader, self.peer, self.member, self.other = [
            'media_player.'+role for role in ('leader','peer','member','other')]
        self.base = dict.fromkeys((self.leader,self.peer),(self.leader,self.peer))
        self.base[self.member] = (self.member,)
        self.joined = dict.fromkeys((self.leader,self.peer,self.member),(self.leader,self.peer,self.member))

    def observe(self, a, b, times=(12,14), before=None):
        return join_topology(leader=self.leader,member=self.member,started_at=10,
                             before=JoinTopology(9,before or self.base),
                             after=[JoinTopology(t,g) for t,g in zip(times,(a,b))])

    def test_device_rejected_is_not_a_timeout_or_a_text_match(self):
        rejected=transport_evidence(HAStructuredError())
        self.assertEqual((rejected.status,rejected.code),('device_rejected','806'))
        self.assertEqual(transport_evidence(TimeoutError('806')).status,'timeout')
        self.assertEqual(transport_evidence(Exception('Sonos UPnP error code 806')).status,'error_unclassified')
        self.assertEqual(transport_evidence(None).status,'returned')
        self.assertNotIn('private',repr(rejected))

    def test_group_can_be_observed_after_a_late_or_ambiguous_request(self):
        self.assertEqual(self.observe(self.joined,self.joined),'requested_group_observed')
        self.assertEqual(self.observe(self.base,self.base),'prior_groups_observed')

    def test_no_claim_from_a_single_fresh_read_or_a_stale_sample(self):
        self.assertEqual(self.observe(self.base,self.joined),'unconfirmed')
        self.assertEqual(self.observe(self.joined,self.joined,(9,14)),'unconfirmed')
        self.assertEqual(self.observe(self.joined,self.joined,(12,12.2)),'unconfirmed')
        self.assertEqual(self.observe(self.joined,self.joined,(71,73)),'unconfirmed')

    def test_partial_or_different_group_is_never_an_acknowledgement(self):
        self.assertEqual(self.observe(self.joined,self.joined|{self.member:(self.member,)}),'unconfirmed')
        different={**self.base,self.member:(self.other,self.member),self.other:(self.other,self.member)}
        self.assertEqual(self.observe(different,different),'unconfirmed')
        competing=self.joined|{self.other:(self.other,self.member)}
        self.assertEqual(self.observe(competing,competing),'unconfirmed')

    def test_does_not_infer_a_new_join_if_it_was_already_grouped(self):
        self.assertEqual(self.observe(self.joined,self.joined,before=self.joined),'unconfirmed')

    def followup(self, a, b, *, times=(12,14), playing=True, **changes):
        audible = frozenset({self.other}) if playing else frozenset()
        args = dict(leader=self.leader, member=self.member, started_at=10, now=14,
                    before=JoinTopology(9,self.base), failure=transport_evidence(HAStructuredError()),
                    after=[JoinTopology(t,g,audible) for t,g in zip(times,(a,b))],
                    intent_revision=7, current_revision=7, intent_allowed=True, alternate=self.other)
        return review_join_followup(**(args | changes))

    def test_explicit_rejection_and_intact_groups_only_suggest_an_alternate_for_review(self):
        independent = self.base | {self.other:(self.other,)}
        recommendation = self.followup(independent,independent)
        self.assertEqual((recommendation.status,recommendation.candidate),('alternate_for_review',self.other))
        for changes in ({'alternate':None},{'alternate':self.peer},{'playing':False}):
            self.assertEqual(self.followup(independent,independent,**changes).status,'keep_groups')

    def test_timeout_or_side_group_is_never_an_alternate_review(self):
        independent = self.base | {self.other:(self.other,)}
        for error in (TimeoutError(), RuntimeError('806'), None):
            self.assertEqual(self.followup(independent,independent,failure=transport_evidence(error)).status,'keep_groups')
        side = self.base | {self.other:(self.other,self.member),self.member:(self.other,self.member)}
        self.assertEqual(self.followup(side,side).status,'keep_groups')
        self.assertEqual(self.followup(side,independent).status,'keep_groups')

    def test_new_presence_or_manual_stop_cancels_the_old_intent(self):
        independent = self.base | {self.other:(self.other,)}
        self.assertEqual(self.followup(independent,independent,current_revision=8).status,'intent_ended')
        self.assertEqual(self.followup(independent,independent,intent_allowed=False).status,'intent_ended')

    def test_already_joined_after_late_reply_is_not_replayed(self):
        for error in (TimeoutError(),HAStructuredError()):
            outcome=self.followup(self.joined,self.joined,failure=transport_evidence(error))
            self.assertEqual(outcome.status,'requested_group_observed')
            self.assertIsNone(outcome.candidate)

    def test_old_or_unstable_alternate_state_is_rejected(self):
        independent = self.base | {self.other:(self.other,)}
        self.assertEqual(self.followup(independent,independent,now=19).status,'evidence_missing')
        self.assertEqual(self.followup(independent,independent,now=13).status,'evidence_missing')
        another = 'media_player.elsewhere'
        extended = independent | {self.other:(self.other,another),another:(self.other,another)}
        self.assertEqual(self.followup(extended,independent).status,'keep_groups')
        self.assertEqual(self.followup(independent,independent | {another:(another,self.other)}).status,'keep_groups')
