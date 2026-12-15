/**
 * Evaluador seguro de expresiones aritméticas simples para campos de monto.
 * Soporta sumas (+), restas (-), multiplicaciones (*, x, X, ×) y divisiones (/, ÷),
 * con respeto de precedencia de operadores y paréntesis opcionales.
 * No utiliza eval() ni Function() por seguridad.
 */

class ExpressionParser {
  private pos = 0;

  private readonly input: string;

  constructor(input: string) {
    this.input = input;
  }

  parse(): number {
    const result = this.parseExpression();
    if (this.pos < this.input.length) {
      throw new Error(`Carácter inesperado en posición ${this.pos}: ${this.input[this.pos]}`);
    }
    return result;
  }

  private parseExpression(): number {
    let value = this.parseTerm();
    while (this.pos < this.input.length) {
      const op = this.input[this.pos];
      if (op === '+' || op === '-') {
        this.pos += 1;
        const nextTerm = this.parseTerm();
        value = op === '+' ? value + nextTerm : value - nextTerm;
      } else {
        break;
      }
    }
    return value;
  }

  private parseTerm(): number {
    let value = this.parseFactor();
    while (this.pos < this.input.length) {
      const op = this.input[this.pos];
      if (op === '*' || op === '/') {
        this.pos += 1;
        const nextFactor = this.parseFactor();
        if (op === '/') {
          if (nextFactor === 0) {
            throw new Error('División por cero');
          }
          value /= nextFactor;
        } else {
          value *= nextFactor;
        }
      } else {
        break;
      }
    }
    return value;
  }

  private parseFactor(): number {
    if (this.pos < this.input.length) {
      const op = this.input[this.pos];
      if (op === '+') {
        this.pos += 1;
        return this.parseFactor();
      }
      if (op === '-') {
        this.pos += 1;
        return -this.parseFactor();
      }
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    if (this.pos >= this.input.length) {
      throw new Error('Fin de expresión inesperado');
    }

    if (this.input[this.pos] === '(') {
      this.pos += 1;
      const val = this.parseExpression();
      if (this.pos >= this.input.length || this.input[this.pos] !== ')') {
        throw new Error('Paréntesis de cierre faltante');
      }
      this.pos += 1;
      return val;
    }

    const start = this.pos;
    let hasDot = false;
    while (this.pos < this.input.length) {
      const ch = this.input[this.pos];
      if (ch >= '0' && ch <= '9') {
        this.pos += 1;
      } else if (ch === '.' && !hasDot) {
        hasDot = true;
        this.pos += 1;
      } else {
        break;
      }
    }

    if (start === this.pos) {
      throw new Error(`Se esperaba un número en la posición ${this.pos}`);
    }

    const numStr = this.input.slice(start, this.pos);
    const num = parseFloat(numStr);
    if (Number.isNaN(num)) {
      throw new Error(`Número inválido: ${numStr}`);
    }
    return num;
  }
}

/**
 * Normaliza y formatea un valor numérico resultante de una evaluación matemática.
 */
function formatResult(value: number, maxDecimals: number): string {
  const factor = 10 ** maxDecimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return String(rounded);
}

/**
 * Verifica si el string contiene una expresión matemática candidata a ser evaluada.
 */
export function isMathExpression(input: string): boolean {
  if (!input || typeof input !== 'string') return false;
  const trimmed = input.trim();
  const sanitized = trimmed
    .replace(/[xX×]/g, '*')
    .replace(/÷/g, '/')
    .replace(/,/g, '.')
    .replace(/\s+/g, '');

  const withoutLeadingSign = sanitized.replace(/^[+-]/, '');
  const hasOperator = /[+\-*/]/.test(withoutLeadingSign);
  return (hasOperator || sanitized.includes('(')) && /^[0-9.+\-*/()]+$/.test(sanitized);
}

/**
 * Evalúa una expresión matemática simple de forma segura.
 * Si la expresión es válida y contiene operaciones aritméticas, retorna el resultado como string.
 * Si la expresión es un número plano, vacía o inválida (incompleta, caracteres no válidos, etc.),
 * retorna el valor original (trimmed).
 *
 * @param input Texto introducido por el usuario, ej. "15000+4500", "20000-5000", "12000*2"
 * @param maxDecimals Cantidad máxima de decimales a redondear (por defecto 2)
 */
export function evaluateMathExpression(input: string, maxDecimals = 2): string {
  if (!input || typeof input !== 'string') return input;
  const trimmed = input.trim();
  if (!trimmed) return trimmed;

  // Normalizar multiplicaciones, divisiones y separadores decimales
  const sanitized = trimmed
    .replace(/[xX×]/g, '*')
    .replace(/÷/g, '/')
    .replace(/,/g, '.')
    .replace(/\s+/g, '');

  const withoutLeadingSign = sanitized.replace(/^[+-]/, '');
  const hasOperator = /[+\-*/]/.test(withoutLeadingSign);

  // Si no contiene operadores ni paréntesis, no es una expresión a evaluar
  if (!hasOperator && !sanitized.includes('(')) {
    return trimmed;
  }

  // Comprobar que solo contenga caracteres válidos para una expresión aritmética
  if (!/^[0-9.+\-*/()]+$/.test(sanitized)) {
    return trimmed;
  }

  try {
    const parser = new ExpressionParser(sanitized);
    const result = parser.parse();
    if (!Number.isFinite(result)) {
      return trimmed;
    }
    return formatResult(result, maxDecimals);
  } catch {
    // Si hay un error de sintaxis (ej. "15000+"), mantener el texto ingresado sin romper la UI
    return trimmed;
  }
}
