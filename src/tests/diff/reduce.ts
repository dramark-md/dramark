export function reduceSource(source: string, matches: (candidate: string) => boolean, budget = 300): string {
  function reduce(parts: string[]): string {
    let granularity = 2;
    while (parts.length && budget > 0) {
      const size = Math.ceil(parts.length / granularity);
      let reduced = false;
      for (let start = 0; start < parts.length && budget > 0; start += size) {
        const next = parts.slice(0, start).concat(parts.slice(start + size));
        budget -= 1;
        if (matches(next.join(''))) {
          parts = next;
          granularity = Math.max(2, granularity - 1);
          reduced = true;
          break;
        }
      }
      if (!reduced) {
        if (size === 1) break;
        granularity = Math.min(parts.length, granularity * 2);
      }
    }
    return parts.join('');
  }

  const lines = source.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
  const short = reduce(lines);
  return reduce(short.match(/\r\n|[\s\S]/gu) ?? []);
}
