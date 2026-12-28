// Texts that look like something nobody else should have: card numbers, keys and tokens. A guess from their looks, so
// that they do not get into a routine by way of a comment.

const PREFIX = /\b(sk|pk|rk|ghp|gho|ghs|ghu|glpat|github_pat|xox[abprs]|hf|npm|AKIA|ASIA|AIza|ya29|eyJ)[-_.]?[A-Za-z0-9][\w.-]{12,}/;

/** Whether the digits are those of a payment card: 13 to 19, and the check digit is right. */
function isCard(text: string): boolean {
  const digits = text.replace(/[ -]/g, "");
  if (!/^\d{13,19}$/.test(digits)) return false;
  const sum = [...digits].reverse().reduce((total, digit, i) => {
    const value = Number(digit) * (i % 2 ? 2 : 1);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

/** Long, without a space, and letters and digits mixed as no word mixes them. */
function isRandom(text: string): boolean {
  if (text.length < 20 || !/^[\w+/=.~%-]+$/.test(text)) return false;
  const turns = text.match(/[a-z](?=\d)|\d(?=[a-z])/gi)?.length ?? 0;
  return turns >= 3 || (/[a-z]/.test(text) && /[A-Z]/.test(text) && turns >= 2);
}

/** Whether a text has something in it that looks like a card number, a key or a token. */
export const secretText = (text: string): boolean =>
  PREFIX.test(text) || (text.match(/\d(?:[ -]?\d){12,18}/g) ?? []).some(isCard) || text.split(/\s+/).some(isRandom);
