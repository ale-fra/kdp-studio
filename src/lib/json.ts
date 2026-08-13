export function stripJsonFences(value: string) {
  return value.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
}

export function extractJsonCandidate(value: string) {
  const text = stripJsonFences(value);
  const startIndex = [...text].findIndex((character) => character === '{' || character === '[');
  if (startIndex < 0) return text;

  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let index = startIndex; index < text.length; index += 1) {
    const character = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === '{' || character === '[') stack.push(character === '{' ? '}' : ']');
    else if (character === '}' || character === ']') {
      if (stack.at(-1) !== character) break;
      stack.pop();
      if (stack.length === 0) return text.slice(startIndex, index + 1);
    }
  }
  return text.slice(startIndex);
}

export function parseModelJson(value: string): unknown {
  const text = stripJsonFences(value);
  try {
    return JSON.parse(text);
  } catch {
    return JSON.parse(extractJsonCandidate(text));
  }
}
