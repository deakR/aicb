import Fuse from "fuse.js";


export function findBestMatch(query: string, candidates: string[]): { match: string; score: number } | null {
  const fuse = new Fuse(candidates, { includeScore: true, threshold: 0.7 });
  const result = fuse.search(query);
  
  if (result.length > 0 && result[0].score !== undefined) {
    return { match: result[0].item, score: 1.0 - result[0].score };
  }
  return null;
}
