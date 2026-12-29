import React from 'react';
import { normalizeMathText } from '../../src/lib/math-format';

const SUB_SUP_PATTERN =
  /([A-Za-zα-ωΑ-Ω0-9)\]])(?:\_\{([^}]+)\}|\_([A-Za-z0-9]{1,3})\b|\^\{([^}]+)\}|\^([A-Za-z0-9+\-]{1,3}))/g;

function renderFormattedLine(line: string, lineKey: number): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  SUB_SUP_PATTERN.lastIndex = 0;

  while ((match = SUB_SUP_PATTERN.exec(line)) !== null) {
    const fullMatch = match[0];
    const base = match[1];
    const bracedSub = match[2];
    const simpleSub = match[3];
    const bracedSup = match[4];
    const simpleSup = match[5];

    // Skip snake_case programming identifiers (e.g., user_id, max_value, file_name)
    const beforeChar = match.index > 0 ? line[match.index - 1] : '';
    const isLikelySnakeCase =
      (bracedSub === undefined && simpleSub !== undefined && simpleSub.length >= 2 && /[a-z]{2,}/.test(simpleSub)) ||
      (bracedSub === undefined && simpleSub !== undefined && /[a-z]/.test(beforeChar) && line.slice(match.index - 2, match.index + 1).match(/^[a-z]{3}$/));

    if (isLikelySnakeCase) {
      continue;
    }

    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }

    const key = `${lineKey}-${match.index}`;
    if (bracedSub !== undefined || simpleSub !== undefined) {
      nodes.push(
        <React.Fragment key={key}>
          {base}
          <sub className="text-[0.72em] leading-none font-medium align-sub">
            {bracedSub ?? simpleSub}
          </sub>
        </React.Fragment>
      );
    } else if (bracedSup !== undefined || simpleSup !== undefined) {
      nodes.push(
        <React.Fragment key={key}>
          {base}
          <sup className="text-[0.72em] leading-none font-medium align-super">
            {bracedSup ?? simpleSup}
          </sup>
        </React.Fragment>
      );
    } else {
      nodes.push(fullMatch);
    }

    lastIndex = match.index + fullMatch.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

/**
 * Safely renders AI-generated study text with clean human-readable math:
 * removes `$` delimiters & raw LaTeX (`\frac`, `\eta`), replaces Greek words
 * in equations with symbols (`η`, `Ω`, `Δ`), and renders subscripts/superscripts
 * (`r_d` -> r<sub>d</sub>, `V_T` -> V<sub>T</sub>, `x^2` -> x<sup>2</sup>) using
 * native React elements (zero dangerouslySetInnerHTML).
 */
export function MathText({ text }: { text: string }) {
  const normalized = normalizeMathText(text);
  const lines = normalized.split('\n');
  return (
    <>
      {lines.map((line, i) => (
        <React.Fragment key={i}>
          {i > 0 && <br />}
          {renderFormattedLine(line, i)}
        </React.Fragment>
      ))}
    </>
  );
}
