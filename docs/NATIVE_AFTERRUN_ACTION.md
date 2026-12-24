# Native Aktion: beobachteten Nachlauf vergleichen

`pilotsuite_single_action.compare_afterrun` ist eine native Antwortaktion, kein Schalt-, Lern-, Prüfphasen- oder Konfigurationsauftrag. Sie verwendet denselben geladenen Originalregel-Resolver und denselben zweistündigen Recorder-Leseweg wie der PilotSuite-Brain- und Automationseditor. Keine zweite Regelanalyse, keine Wiederholung des alten Helpers und keine automatische Empfehlung.

Explizite Eingaben: Habitus-Anwesenheitsanker, vorhandene Originalautomation und ihr eindeutiger Minutenhelfer, bestätigter Timer-Startpfad (`action/0/choose/0/sequence/0` für Abwesenheitsstart oder `action/1/then/0` für Präsenzimpuls), Vergleichskandidat im Bereich 5–30 Minuten und im aktuellen Originalhelper-Raster. Nur aktive menschliche Administratoren mit aktueller lesender Berechtigung und aktiver nativer PilotSuite-Workspace-Zuordnung. Kein erfundener WebSocket-Principal, kein Systemakteur. Die native Bindung, Regel, Helfer, aktuelle Werte, Zeitscheibe und Berechtigung werden vor und nach der beobachteten Lesung geprüft.

Antwort: Ausgangsdauer, Kandidat, erlaubtes Helper-Raster, Zahl tatsächlich vollständig beobachteter Aus→Ein-Anwesenheitsintervalle, bekannte Unterbrechungen, erkennbarer Initialwert sowie abgedeckte beobachtete Rückkehrintervalle für die fünf Varianten und die ausgewählte Vergleichsdauer. Null bedeutet nicht belegt oder nicht im Raster. Historische Rückkehrintervalle sagen nichts über Ursachen, Timer-Abschlüsse, Schaltaufträge, Energie oder ausbleibende Rückkehr aus. Die vollständige Abdeckung bleibt ausdrücklich unbestätigt; keine 1–10-Bewertung, keine Empfehlung. Fehler/Stale Scope liefern keine Auswertung.

Die genuine Core-2026.12.2/2026.12.3-Service-Fixture verwendet eine disposable, tatsächlich geladene native Timer-Automation und einen vorhandenen Helper, synthetische Recorder-Zeilen und keine Geräteservices. Zusätzlich prüft die bereits vorhandene genuine Recorder-Fixture den identischen Ein-Anker-Leseweg. Beide gelten erst nach offizieller CI als echte Core-Abnahme. Kein Haushaltszugriff für diese Tests.

### Separate local trial metadata basis (not execution or observation)

The native `afterrun_trial` metadata OPEN now returns a current verified
minutes/grid/UTC-reported snapshot and an opaque expected-basis digest.
The digest binds the exact current loaded rule/helper binding and revision,
configuration, path, actor and session. It is not a permission or a one-time
action grant. The existing native session and current authorization checks
remain mandatory. The UI only enables a new metadata START when the returned
basis exactly matches the current original HA helper, including its
microsecond timestamp. Old native responses may still display prior
historical metadata; absence of the basis disables new starts.

Current clients include exact integer `basis_protocol:1` on both OPEN and
START; only a marked response with the matching basis can enable START.
Older unmarked clients may read an authorized existing active metadata
receipt without the digest. Missing metadata is reported as
`basis_capability_required` without `available:false`, and expired
metadata is `read_only_history` with its original historical fields and
reason `basis_capability_required`. These states deliberately cannot enable
older clients' START button. Invalid markers and all unmarked START requests
are denied before acquiring the trial lock or saving. New clients against
an older server may receive an unknown-field rejection; they never fall
back to the old request shape.

The START request must include that exact digest in `expected_basis`.
Under the existing Store lock, the server resolves the live binding after
loading metadata and rejects stale or missing basis before saving. An old App
that omits the marker or digest fails closed against this newer native version; no
automatic retry or protocol fallback. Repeated explicit identical
binding/baseline/helper timestamp/candidate/duration may return the same
existing receipt without another save; modified requests do not masquerade
as that receipt. The metadata store format, helper control, observation and
quality readiness are unchanged.

If authority or helper data changes while the Store's I/O is in flight,
metadata may already have been written before final reauthorization denies
the reply. Do not claim a rollback or no metadata write in that case. The
UI invalidates the response and requires reopening the original editor to
read any saved historical metadata. No automatic replay, rollback, timer
start, helper write or observation is added.
