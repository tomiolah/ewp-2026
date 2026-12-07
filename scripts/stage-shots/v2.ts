import * as p from "@clack/prompts";
import { $ } from "bun";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

const PRO_URL = "http://localhost:1025";
const PLAYLIST_NAME = "ewp-2026";
const DISPLAY_ID = "2";
const OUT_DIR = "./stage-exports";

async function api<T>(path: string): Promise<T> {
  const res = await fetch(`${PRO_URL}${path}`);
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : ({} as T);
}

p.intro(`ProPresenter Stage Exporter (${PLAYLIST_NAME})`);

// 1. Find the playlist UUID
const playlists = await api<Array<{ id: { uuid: string; name: string } }>>("/v1/playlists");
const target = playlists.find((pl) => pl.id.name === PLAYLIST_NAME);
if (!target) {
  p.cancel(`Playlist "${PLAYLIST_NAME}" not found.`);
  process.exit(1);
}

// 2. Fetch all items in the playlist (preserving original playlist index for API triggers)
const playlistData = await api<{ items: Array<{ id: { uuid: string; name: string }; type: string }> }>(
  `/v1/playlist/${target.id.uuid}`
);

const presentations = playlistData.items
  .map((item, itemIdx) => ({ item, itemIdx }))
  .filter(({ item }) => item && item.type === "presentation");

// 3. Interactive multi-select wizard (Space = toggle, A = select all, Enter = confirm)
const selected = await p.multiselect({
  message: "Select songs to export (Space to toggle, A for all, Enter to run):",
  options: presentations.map((entry, idx) => ({
    value: entry,
    label: `${String(idx + 1).padStart(2, "0")}. ${entry.item.id.name}`,
  })),
  required: true,
});

if (p.isCancel(selected)) {
  p.cancel("Export cancelled.");
  process.exit(0);
}

await mkdir(OUT_DIR, { recursive: true });
const spin = p.spinner();

// 4. Export selected song(s)
for (const { item, itemIdx } of selected) {
  spin.start(`Loading "${item.id.name}"...`);

  await api(`/v1/playlist/${target.id.uuid}/${itemIdx}/trigger`);
  await Bun.sleep(400);

  const active = await api<{ presentation: { groups: Array<{ slides: unknown[] }> } }>(
    "/v1/presentation/active"
  );
  const totalSlides = active.presentation.groups.reduce((sum, g) => sum + g.slides.length, 0);

  const safeNameWithoutNumber = item.id.name.replace(/[/\\?%*:|"<>]/g, "-");
  const safeName = `${String(itemIdx + 1).padStart(2, "0")} - ${safeNameWithoutNumber}`;
  const songImgDir = join(OUT_DIR, safeName);

  await rm(songImgDir, { recursive: true, force: true });
  await mkdir(songImgDir, { recursive: true });

  for (let slideIdx = 0; slideIdx < totalSlides; slideIdx++) {
    spin.message(`Exporting "${item.id.name}" (${slideIdx + 1}/${totalSlides})...`);
    await api(`/v1/presentation/active/${slideIdx}/trigger`);
    await Bun.sleep(350);

    const imgPath = join(songImgDir, `slide_${String(slideIdx + 1).padStart(3, "0")}.png`);
    await $`screencapture -x -D ${DISPLAY_ID} ${imgPath}`;
  }

  const pngs = (await readdir(songImgDir))
    .filter((f) => f.endsWith(".png"))
    .sort()
    .map((f) => join(songImgDir, f));

  if (pngs.length > 0) {
    const pdfPath = join(OUT_DIR, `${safeNameWithoutNumber}.pdf`);
    await $`img2pdf --pagesize 1920ptx1080pt ${pngs} -o ${pdfPath}`;
    spin.stop(`Saved ${pdfPath} (${totalSlides} slides)`);
  } else {
    spin.stop(`Skipped "${item.id.name}" (no slides)`);
  }
}

p.outro("All selected songs exported!");