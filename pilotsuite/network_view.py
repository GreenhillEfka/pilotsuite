"""H02: passive Matter inventory + version-bound native map offer.

No topology, API, URL, socket, subscription, scan, persistence or action here.
The existing owner snapshot supplies the admitted native members, the already
received state rows and trusted HA WS welcome version. HA, not PilotSuite,
owns the native topology view and its separate refresh control.
"""
import health_view


# Verified in HA Core 2026.12.3's exact frontend pin (20261125.7).
# Do not extrapolate to unverified release/dev or custom frontend builds.
VERIFIED_CORE = "2026.12.3"
ROUTE_KIND = "matter_network_map"


def project_matter_map(members, states, *, zones, owner_verified, scope_valid,
                       stream_valid, core_version, as_of, incident_key):
    """Project only a qualified Matter subset of the existing Health roster.

    owner_verified and scope_valid must be derived from the same existing
    owner/structure checks which allow H01, not from a browser claim. The
    version is the already observed HA WebSocket welcome value; no extra
    query. A native registry platform is evidence of integration membership
    only, NOT physical connectivity, server capability or polling cadence.

    Returns None if the caller or whole admitted roster is not qualified.
    The wire includes no member/device/entity ID, address, topology edge,
    network name, config entry, credential, or raw device/attribute data.
    """
    if owner_verified is not True or scope_valid is not True:
        return None
    # Validate the WHOLE existing roster before filtering: a conflicting
    # native binding must not become valid just because it is filtered out.
    if health_view._roster(members, zones) is None:
        return None
    matter = {key: binding for key, binding in members.items()
              if binding[1] == "matter"}
    baseline = health_view.project_health(
        matter, states, zones=zones, scope_valid=scope_valid,
        stream_valid=stream_valid, as_of=as_of, incident_key=incident_key)
    if baseline["scope_valid"] is not True or baseline["summary"] is None:
        return None

    # Reuse the same H01 interpretation of reports and the deduplicated
    # device count. Do not copy incident details, states or permissions
    # into a second device inventory.
    summary = baseline["summary"]
    if not baseline["stream_valid"]:
        reason = "stream_unverified"
    elif summary["device_count"] == 0:
        reason = "no_admitted_device"
    elif not isinstance(core_version, str) or core_version != VERIFIED_CORE:
        reason = "version_unverified"
    else:
        reason = "verified_core_route"
    kind = ROUTE_KIND if reason == "verified_core_route" else None
    return dict(schema=1, source="admitted_native_matter_registry",
                scope_valid=True, stream_valid=baseline["stream_valid"], as_of=baseline["as_of"],
                inventory=dict(counts=summary["counts"], device_count=summary["device_count"]),
                zones=[dict(zone_id=z["zone_id"], counts=z["counts"], device_count=z["device_count"])
                       for z in baseline["zones"]],
                map=dict(route_kind=kind, reason=reason, topology_status="not_loaded",
                         collected_at=None, server_support="unknown"))
