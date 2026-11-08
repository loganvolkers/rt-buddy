import { Directory, Paths } from 'expo-file-system';
import { useState } from 'react';
import { type SelfTestCheck, type SelfTestResult, runSelfTest } from '@rt-buddy/core';
import { ExpoFileSystem } from '../expo-fs';
import { expoAesGcm } from '../native-crypto';
import { Body, Busy, Button, Card, Heading, Notice, Screen, Title } from '../ui';

/**
 * Runs core's self-test on this phone's JavaScript engine and storage.
 * Used by the Speedrun flow in CI; also handy for bug reports. Uses only
 * scratch files and an in-memory timestamp server, never the network.
 */
export function DiagnosticsScreen() {
  const [running, setRunning] = useState(false);
  const [checks, setChecks] = useState<SelfTestCheck[]>([]);
  const [result, setResult] = useState<SelfTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    setChecks([]);
    setResult(null);
    setError(null);
    try {
      const fs = new ExpoFileSystem(new Directory(Paths.cache, 'diagnostics'));
      const r = await runSelfTest({
        fs,
        scratchDir: '/run',
        sizeMB: 16,
        aes: expoAesGcm,
        onCheck: (c) => {
          console.log(`RTB_SELFTEST_CHECK ${JSON.stringify(c)}`);
          setChecks((prev) => [...prev, c]);
        },
      });
      console.log(`RTB_SELFTEST_RESULT ${JSON.stringify(r)}`);
      setResult(r);
    } catch (e) {
      const msg = e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e);
      console.log(`RTB_SELFTEST_CRASH ${JSON.stringify(msg)}`);
      setError(msg);
    } finally {
      setRunning(false);
    }
  };

  return (
    <Screen>
      <Title>Diagnostics</Title>
      <Body muted>Checks that this phone can hash, encrypt, sign, timestamp and export evidence. It uses about 20 MB of temporary space and no network.</Body>
      {running ? <Busy label="Running self-test…" /> : <Button label="Run self-test" onPress={run} />}
      {checks.map((c) => (
        <Card key={c.name}>
          <Body>
            {c.ok ? '✅ Passed' : '❌ Failed'}: {c.name}
          </Body>
          <Body muted>
            {c.ms} ms{c.detail ? ` · ${c.detail}` : ''}
          </Body>
        </Card>
      ))}
      {result ? (
        <>
          <Heading glyph={result.ok ? '🎉' : '⚠️'}>{result.ok ? 'Self-test passed' : 'Self-test failed'}</Heading>
          <Body muted>
            Engine: {result.engine}. SHA-256 {result.speed.sha256} MB/s, vault write {result.speed.vaultWrite} MB/s, read {result.speed.vaultRead} MB/s.
          </Body>
        </>
      ) : null}
      {error ? <Notice tone="error">Self-test crashed: {error}</Notice> : null}
    </Screen>
  );
}
