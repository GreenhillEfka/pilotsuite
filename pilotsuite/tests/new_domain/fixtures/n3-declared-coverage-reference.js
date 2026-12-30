// Rein fachliche, fiktive N3-Referenz. Keine Produktintegration.
// "Abdeckung" ist eine vorgegebene Fachfeststellung, kein ermitteltes Ergebnis.
const FACHROLLEN = [
  "Anwesenheit", "Nachlauf", "Helligkeit", "Licht",
  "Zeitfenster", "Atmosphäre", "Medienquelle"
];

function beschreibeFiktiveVorlagenlage(deklaration) {
  function text(zustand, gruende) {
    return { zustand, gruende };
  }

  const abdeckung = deklaration && deklaration.abdeckung;

  // Die tatsächlich als passend deklarierte vorhandene Variante hat Vorrang.
  // Eine hypothetische andere Vorlage bestimmt nicht ihre Voraussetzungen.
  if (abdeckung === "passend-individuell") {
    return text("passt", [
      "Eine passende vorhandene individuelle Variante ist ausdrücklich belegt.",
      "Ihre bestehende Zuordnung bleibt maßgeblich; keine zusätzliche Vorlage."
    ]);
  }
  if (abdeckung === "passend-standard") {
    return text("passt", [
      "Eine passende vorhandene Standardvariante ist ausdrücklich belegt.",
      "Ihre bestehende Zuordnung bleibt maßgeblich; keine zusätzliche Vorlage."
    ]);
  }
  if (abdeckung !== "luecke-belegt") {
    return text("unklar", [
      "Die vorhandene Funktionsabdeckung ist nicht eindeutig belegt.",
      "Unklare oder fehlende Angaben sind keine bestätigte Funktionslücke."
    ]);
  }

  const gruende = ["Eine Funktionslücke wurde ausdrücklich als belegt deklariert."];
  const vorlage = deklaration.vorlage;
  const rollenliste = liste => Array.isArray(liste) &&
    liste.length <= FACHROLLEN.length &&
    Array.from(liste).every(rolle => FACHROLLEN.includes(rolle)) &&
    new Set(liste).size === liste.length;

  // Die Lücke und die fachlichen Voraussetzungen einer Vorlage sind verschieden.
  const erforderlich = vorlage && vorlage.erforderlich;
  const optional = vorlage && vorlage.optional;
  if (!rollenliste(erforderlich) || !rollenliste(optional) ||
      erforderlich.some(rolle => optional.includes(rolle))) {
    gruende.push("Die deklarierten Vorlagenrollen sind unklar oder widersprüchlich.");
    return text("belegte Lücke", gruende);
  }

  const rollenstand = deklaration.rollenstand;
  const fehlt = [];
  const unbekannt = [];
  for (const rolle of erforderlich) {
    const stand = rollenstand && Object.hasOwn(rollenstand, rolle)
      ? rollenstand[rolle] : undefined;
    if (stand === "fehlt") fehlt.push(rolle);
    else if (stand !== "vorhanden") unbekannt.push(rolle);
  }

  if (fehlt.length) {
    gruende.push("Ausdrücklich fehlende erforderliche Rollen: " + fehlt.join(", ") + ".");
  }
  if (unbekannt.length) {
    gruende.push("Unklare erforderliche Rollen: " + unbekannt.join(", ") + ".");
  }
  if (erforderlich.length === 0) {
    gruende.push("Die fiktive Vorlage deklariert keine erforderlichen Rollen.");
  } else if (!fehlt.length && !unbekannt.length) {
    gruende.push("Alle erforderlichen Rollen der fiktiven Vorlage sind als vorhanden deklariert.");
  }
  if (optional.length) {
    gruende.push("Optionale Rollen sind keine zusätzlichen Pflichtvoraussetzungen.");
  }
  gruende.push("Nur fachliche Beschreibung, kein Nachweis einer tatsächlichen Regelbindung oder Übernahme.");
  return text("belegte Lücke", gruende);
}
