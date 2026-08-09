// Regenerates src/data/inPlaces.json from the GeoNames India extract (npm run update-locations).
import JSZip from "jszip";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "inPlaces.json");

// Places with no recorded population are almost all uninhabited micro-features,
// and they actively cause wrong answers: GeoNames has a population-0 "Calicut"
// in the Andamans, 1800km from the real Calicut/Kozhikode in Kerala. Dropping
// them removes the collision and 98% of the file size.
const MIN_POPULATION = 1;

/** Old/English names worth searching by ("Calicut" -> Kozhikode). Skips the
 *  long tail of non-Latin transliterations ("kalikotu", "qwzyqwd"). */
function usefulAliases(raw: string, name: string): string[] {
  return raw
    .split(",")
    .map((a) => a.trim())
    .filter((a) => /^[A-Z][a-z]{2,}(\s[A-Za-z]+)*$/.test(a) && a.toLowerCase() !== name.toLowerCase())
    .slice(0, 4);
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function unzipEntry(zipped: Buffer, entry: string): Promise<string> {
  const file = (await JSZip.loadAsync(zipped)).file(entry);
  if (!file) throw new Error(`${entry} not found in archive`);
  return file.async("string");
}

console.log("Downloading admin1 codes…");
const admin1Raw = await download("https://download.geonames.org/export/dump/admin1CodesASCII.txt");
const states = new Map<string, string>();
for (const line of admin1Raw.toString("utf8").split("\n")) {
  const [code, name] = line.split("\t");
  if (code?.startsWith("IN.")) states.set(code.slice(3), name);
}
console.log(`  ${states.size} Indian states/UTs`);

console.log("Downloading IN.zip (~16MB)…");
const text = await unzipEntry(await download("https://download.geonames.org/export/dump/IN.zip"), "IN.txt");

// Tab-separated. Columns per https://download.geonames.org/export/dump/readme.txt
const places: Array<{ n: string; s: string; lat: number; lng: number; p: number; alt?: string[] }> = [];
for (const line of text.split("\n")) {
  const c = line.split("\t");
  if (c.length < 15 || c[6] !== "P") continue;
  const population = Number(c[14]) || 0;
  if (population < MIN_POPULATION) continue;
  const name = c[1];
  const alt = usefulAliases(c[3] || "", name);
  places.push({
    n: name,
    s: states.get(c[10]) || "",
    lat: Number(Number(c[4]).toFixed(4)),
    lng: Number(Number(c[5]).toFixed(4)),
    p: population,
    ...(alt.length ? { alt } : {}),
  });
}

// Highest population first, so an exact-name tie resolves to the city a user
// actually meant rather than whichever row GeoNames happened to emit first.
places.sort((a, b) => b.p - a.p);

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(
  OUT,
  JSON.stringify({
    _source: "GeoNames (https://www.geonames.org) — CC BY 4.0",
    _generated: new Date().toISOString().slice(0, 10),
    _script: "npm run update-locations",
    places,
  })
);

const kb = (Buffer.byteLength(JSON.stringify(places)) / 1024).toFixed(0);
console.log(`\nWrote ${places.length} places (${kb} KB) to ${OUT}`);
console.log(`Largest: ${places.slice(0, 5).map((p) => p.n).join(", ")}`);
