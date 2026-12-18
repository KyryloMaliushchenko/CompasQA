import { parseFigmaUrl, fetchFigmaFrameImage } from "../skills/figma.js";

async function main() {
  const url = process.argv[2];
  const outPath = process.argv[3];

  if (!url || !outPath) {
    console.error(
      'Usage: qa-compass figma:fetch "https://www.figma.com/design/.../...?node-id=1-2" out.png',
    );
    process.exit(1);
  }

  const ref = parseFigmaUrl(url);
  console.log("fileKey:", ref.fileKey, "nodeId:", ref.nodeId);

  const savedPath = await fetchFigmaFrameImage(ref, outPath);
  console.log("Saved:", savedPath);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
