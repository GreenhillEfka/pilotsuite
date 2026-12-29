"""Synthetic attachment fixtures; consume exact output of the W02 V2 bridge."""
from copy import deepcopy
from pilotsuite.core.w08_learning_context import project_learning_context


def build_fixtures(zone):
    scope = {
        "zone_id": "zone-reading-room", "revision": 7, "module_id": "lighting",
        "presence_reference_id": "main-presence", "observed_role": "light",
        "observed_reference_id": "reading-light", "observed_member_id": "light.reading",
        "source_id": "history-source-fixture", "time_basis": "normalized-ticks",
    }

    def window(wid, start, end, coverage):
        return {"scope": deepcopy(scope), "window_id": wid, "start_tick": start,
                "end_tick": end, "coverage": coverage}

    def event(eid, tick):
        return {"scope": deepcopy(scope), "event_id": eid, "tick": tick}

    history = {
        "scope": deepcopy(scope), "as_of_tick": 10,
        "episode_basis": "externally_qualified", "reference_basis": "not_established",
        "episodes": [window("e1", 0, 5, "complete"), window("e2", 5, 10, "unknown")],
        "reference": [], "observations": [event("earlier", 3)],
    }
    proposal = {"scope": deepcopy(scope), "proposal_id": "question-a",
                "formulated_tick": 10, "start_tick": 10, "end_tick": 15,
                "expected": "observed"}
    later = {"scope": deepcopy(scope), "proposal": deepcopy(proposal),
             "recorded_tick": 15, "window": window("later", 10, 15, "complete"),
             "observations": [event("later-observation", 14)]}
    feedback = {"scope": deepcopy(scope), "proposal": deepcopy(proposal),
                "feedback_id": "response-a", "recorded_tick": 16,
                "choice": "not_helpful", "voluntary": True}
    full = project_learning_context(zone, scope, history=history, proposal=proposal,
                                    later=later, feedback=feedback)
    unknown_later = deepcopy(later)
    unknown_later["window"]["coverage"] = "unknown"
    unknown = project_learning_context(zone, scope, history=history, proposal=proposal,
                                       later=unknown_later, feedback=feedback)
    different_later = deepcopy(later)
    different_later["observations"] = []
    different = project_learning_context(zone, scope, history=history, proposal=proposal,
                                         later=different_later)
    no_proposal = project_learning_context(zone, scope, history=history)
    not_provided = project_learning_context(zone, scope)
    invalid = project_learning_context(zone, scope | {"observed_member_id": "sensor.other_lux"})
    alternate_scope = scope | {"module_id": "overview"}
    alternate = project_learning_context(zone, alternate_scope)
    presence_scope = scope | {"observed_role": "presence",
                              "observed_reference_id": "main-presence",
                              "observed_member_id": "binary_sensor.presence_group"}
    explicit_presence = project_learning_context(zone, presence_scope)
    # A legitimate unknown proposal cannot be adopted using its purported ID.
    invalid_proposal = project_learning_context(
        zone, scope, proposal=proposal | {"scope": alternate_scope})
    assert full["later"]["status"] == "corresponds"
    assert full["feedback"]["choice"] == "not_helpful"
    assert unknown["later"]["status"] == "unknown"
    assert unknown["later"]["reason"] == "coverage_unknown"
    assert different["later"]["status"] == "differs"
    assert invalid["context"] is None
    assert alternate["status"] == explicit_presence["status"] == "linked"
    assert invalid_proposal["proposal"]["status"] == "unknown"
    module_scope = {"zone_id": zone["zone_id"], "revision": zone["revision"],
                    "snapshot_id": zone["snapshot_id"], "module_id": "lighting"}
    return {
        "zone": zone, "moduleScope": module_scope, "proposalId": proposal["proposal_id"],
        "full": full, "unknown": unknown, "different": different,
        "noProposal": no_proposal, "notProvided": not_provided, "invalid": invalid,
        "alternate": alternate, "explicitPresence": explicit_presence,
        "invalidProposal": invalid_proposal,
    }
