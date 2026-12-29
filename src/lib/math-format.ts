const LATEX_COMMANDS: Record<string, string> = {
  // Lowercase Greek
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'θ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  varpi: 'π',
  rho: 'ρ',
  varrho: 'ρ',
  sigma: 'σ',
  varsigma: 'ς',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  // Uppercase Greek
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Upsilon: 'Υ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  // Operators & relations
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  mp: '∓',
  approx: '≈',
  simeq: '≃',
  equiv: '≡',
  neq: '≠',
  ne: '≠',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
  ll: '≪',
  gg: '≫',
  propto: '∝',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  sum: '∑',
  prod: '∏',
  int: '∫',
  oint: '∮',
  circ: '°',
  degree: '°',
  rightarrow: '→',
  to: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  implies: '⇒',
  iff: '⇔',
  therefore: '∴',
  because: '∵',
  forall: '∀',
  exists: '∃',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  perp: '⊥',
  parallel: '∥',
  angle: '∠',
  triangle: '△',
  ldots: '…',
  cdots: '⋯',
  quad: ' ',
  qquad: '  ',
};

const BARE_GREEK_WORDS: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Sigma: 'Σ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
};

function unwrapCommand(input: string, cmd: string): string {
  const marker = `\\${cmd}{`;
  let out = input;
  let guard = 0;
  while (out.includes(marker) && guard < 20) {
    guard += 1;
    const start = out.indexOf(marker);
    let depth = 0;
    let end = -1;
    for (let i = start + marker.length - 1; i < out.length; i++) {
      if (out[i] === '{') depth += 1;
      else if (out[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end === -1) break;
    const inner = out.slice(start + marker.length, end);
    out = out.slice(0, start) + inner + out.slice(end + 1);
  }
  return out;
}

function replaceBracedFrac(input: string): string {
  let out = input;
  let guard = 0;
  while (guard < 25) {
    guard += 1;
    const idx = out.search(/\\d?frac\s*\{/);
    if (idx === -1) break;
    const firstOpen = out.indexOf('{', idx);
    let depth = 0;
    let firstClose = -1;
    for (let i = firstOpen; i < out.length; i++) {
      if (out[i] === '{') depth += 1;
      else if (out[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          firstClose = i;
          break;
        }
      }
    }
    if (firstClose === -1) break;
    const secondOpen = out.indexOf('{', firstClose + 1);
    if (secondOpen === -1 || out.slice(firstClose + 1, secondOpen).trim().length > 0) break;
    depth = 0;
    let secondClose = -1;
    for (let i = secondOpen; i < out.length; i++) {
      if (out[i] === '{') depth += 1;
      else if (out[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          secondClose = i;
          break;
        }
      }
    }
    if (secondClose === -1) break;

    const num = out.slice(firstOpen + 1, firstClose).trim();
    const den = out.slice(secondOpen + 1, secondClose).trim();
    const needsNumParens = /[+\-−]/.test(num) && !num.startsWith('(');
    const needsDenParens = /[+\-−*/\s]/.test(den) && !den.startsWith('(');
    const replacement = `${needsNumParens ? `(${num})` : num} / ${needsDenParens ? `(${den})` : den}`;
    out = out.slice(0, idx) + replacement + out.slice(secondClose + 1);
  }
  return out;
}

function replaceSqrt(input: string): string {
  let out = input;
  let guard = 0;
  while (out.includes('\\sqrt{') && guard < 20) {
    guard += 1;
    const start = out.indexOf('\\sqrt{');
    const open = start + 5;
    let depth = 0;
    let end = -1;
    for (let i = open; i < out.length; i++) {
      if (out[i] === '{') depth += 1;
      else if (out[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end === -1) break;
    const inner = out.slice(open + 1, end).trim();
    const replacement = inner.length <= 2 ? `√${inner}` : `√(${inner})`;
    out = out.slice(0, start) + replacement + out.slice(end + 1);
  }
  return out;
}

/**
 * Converts LaTeX / ASCII math notations (like `$r_d = \frac{\eta V_T}{I_D}$`
 * or `r_d = eta V_T / I_D`) into clean textbook symbols without `$` delimiters
 * or raw backslashes, keeping `_{...}`/`^{...}` tokens ready for visual
 * `<sub>`/`<sup>` rendering in `<MathText />`.
 */
export function normalizeMathText(raw: string): string {
  if (!raw) return '';
  let text = raw;

  // Strip LaTeX math delimiters ($$...$$, $...$, \[...\], \(...\))
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, '$1');
  text = text.replace(/\$([^$\n]+?)\$/g, '$1');
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, '$1');
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, '$1');
  text = text.replace(/\\left|\\right/g, '');

  // Handle \frac, \sqrt, and font/text wrappers
  text = replaceBracedFrac(text);
  text = replaceSqrt(text);
  for (const wrapper of ['text', 'mathrm', 'mathbf', 'mathit', 'mathsf', 'operatorname', 'textbf', 'textit', 'emph']) {
    text = unwrapCommand(text, wrapper);
  }

  // Handle \hat, \bar, \vec cleanly
  text = unwrapCommand(text, 'bar');
  text = unwrapCommand(text, 'vec');
  text = unwrapCommand(text, 'hat');

  // Remove LaTeX escaped spaces/punctuation
  text = text.replace(/\\[,;!]/g, ' ');
  text = text.replace(/\\%/g, '%');
  text = text.replace(/\\_/g, '_');

  // Replace \command with Unicode symbol
  text = text.replace(/\\([A-Za-z]+)/g, (match, cmd: string) => {
    return LATEX_COMMANDS[cmd] ?? match;
  });

  // Replace bare Greek words only when used in equation/variable contexts
  // (e.g. "= eta V_T", "eta_0", "2 pi f", "Delta V", "omega * t")
  const greekPattern = new RegExp(
    `\\b(${Object.keys(BARE_GREEK_WORDS).join('|')})\\b`,
    'g'
  );
  text = text.replace(greekPattern, (word, _g1, offset: number, full: string) => {
    const before = full.slice(Math.max(0, offset - 4), offset);
    const after = full.slice(offset + word.length, offset + word.length + 4);
    const inMathContext =
      /[=+\-*/÷×·(^_\d/]\s*$/.test(before) ||
      /^\s*[=+\-*/÷×·)^_\d]/.test(after) ||
      /^\s+[A-Z][_\s*/=+\-)]/.test(after);
    if (inMathContext) {
      return BARE_GREEK_WORDS[word] ?? word;
    }
    return word;
  });

  // Convert bare sqrt(...) -> √(...) in ASCII math formulas
  text = text.replace(/\bsqrt\s*\(/gi, '√(');

  // Convert standalone * between symbols into clean multiplication dot ·
  text = text.replace(/([A-Za-z0-9α-ωΑ-Ω)\]}])\s*\*\s*([A-Za-z0-9α-ωΑ-Ω(\[{])/g, '$1·$2');

  // Remove stray leftover dollar signs around numbers/formulas only if unbalanced
  if ((text.match(/\$/g) ?? []).length === 1) {
    // keep currency like $50 untouched
    text = text.replace(/\$(?![0-9])/g, '');
  }

  return text;
}

const UNICODE_SUPER: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
};

const UNICODE_SUB: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  a: 'ₐ',
  e: 'ₑ',
  i: 'ᵢ',
  j: 'ⱼ',
  k: 'ₖ',
  l: 'ₗ',
  m: 'ₘ',
  n: 'ₙ',
  o: 'ₒ',
  p: 'ₚ',
  r: 'ᵣ',
  s: 'ₛ',
  t: 'ₜ',
  u: 'ᵤ',
  v: 'ᵥ',
  x: 'ₓ',
};

function mapCharsIfAllExist(str: string, table: Record<string, string>): string | null {
  let out = '';
  for (const ch of str) {
    const mapped = table[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

/**
 * Formats text cleanly for plain-text clipboard copying (converting `x^2` -> `x²`,
 * `V_t` -> `Vₜ`, LaTeX `\eta` -> `η`, removing `$` delimiters).
 */
export function formatMathForCopy(raw: string): string {
  let text = normalizeMathText(raw);
  text = text.replace(/\^\{([^}]+)\}|\^([0-9in+\-]+)/g, (match, braced: string, simple: string) => {
    const inner = braced || simple;
    return mapCharsIfAllExist(inner, UNICODE_SUPER) ?? match;
  });
  // Protect multi-letter snake_case programming identifiers (e.g. user_id, max_value)
  text = text.replace(
    /([A-Za-zα-ωΑ-Ω]+)_(\{[^}]+\}|[A-Za-z0-9+\-]+)/g,
    (match, lhs: string, rhs: string) => {
      const isCodeIdentifier = lhs.length >= 2 && !rhs.startsWith('{') && /^[a-z]{2,}$/.test(rhs);
      if (isCodeIdentifier) return match;
      const inner = rhs.startsWith('{') ? rhs.slice(1, -1) : rhs;
      const mapped = mapCharsIfAllExist(inner, UNICODE_SUB);
      if (mapped) return `${lhs}${mapped}`;
      if (lhs.length === 1 || inner.length === 1) return `${lhs}${inner}`;
      return match;
    }
  );
  return text;
}
