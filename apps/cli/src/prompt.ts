import { createInterface } from 'node:readline';

/**
 * Read a passphrase from RTB_PASSPHRASE, or ask for it on the terminal
 * without echoing it.
 */
export async function getPassphrase(opts: { confirm?: boolean; reason?: string } = {}): Promise<string> {
  const env = process.env.RTB_PASSPHRASE;
  if (env) return env;
  if (!process.stdin.isTTY) {
    throw new Error('No passphrase: set RTB_PASSPHRASE or run in a terminal.');
  }
  const first = await askHidden(`${opts.reason ?? 'Case passphrase'}: `);
  if (opts.confirm) {
    if (first.length < 8) throw new Error('Use a passphrase of at least 8 characters.');
    const second = await askHidden('Repeat passphrase: ');
    if (first !== second) throw new Error('Passphrases did not match.');
  }
  return first;
}

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput?: (s: string) => void; output: NodeJS.WriteStream };
    let asked = false;
    out._writeToOutput = (s: string) => {
      if (!asked) {
        process.stdout.write(s);
        asked = true;
      } else if (s.includes('\n') || s.includes('\r')) process.stdout.write('\n');
    };
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}
