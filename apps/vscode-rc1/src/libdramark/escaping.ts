const characterNamePunctuation = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g;
const unsafeCharacter = /[\u0000-\u001F\u007F]/;

export function escapeCharacterName(name: string): string | undefined {
  if (name.length === 0 || unsafeCharacter.test(name) || name !== name.trim()) return undefined;
  return name.replace(characterNamePunctuation, (character) => `\\${character}`);
}
