import { checkPastWhen, parseWhen, timeFromFileName, whenInput } from '../src/format';

describe('date and time fields', () => {
  test('parseWhen reads the formats people type, in phone time', () => {
    const at = (s: string) => {
      const d = parseWhen(s);
      return d && [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];
    };
    expect(at('2026-11-14 15:05')).toEqual([2026, 11, 14, 15, 5]);
    expect(at(' 2026-11-14T15:05 ')).toEqual([2026, 11, 14, 15, 5]);
    expect(at('2026-11-14 3:05 pm')).toEqual([2026, 11, 14, 15, 5]);
    expect(at('2026-11-14 12:30 a.m.')).toEqual([2026, 11, 14, 0, 30]);
    expect(at('2026-11-14 9')).toEqual([2026, 11, 14, 9, 0]);
    expect(at('2026-11-14')).toEqual([2026, 11, 14, 12, 0]);
    for (const bad of ['', 'yesterday', '14/11/2026', '2026-02-30', '2026-11-14 25:00', '2026-11-14 10:61', '2026-13-01']) expect(parseWhen(bad)).toBeNull();
  });

  test('whenInput and parseWhen round-trip', () => {
    const d = new Date(2026, 0, 5, 7, 9);
    expect(whenInput(d)).toBe('2026-01-05 07:09');
    expect(parseWhen(whenInput(d))!.getTime()).toBe(d.getTime());
  });

  test('checkPastWhen refuses future times but allows clock drift of a few minutes', () => {
    const now = new Date(2026, 10, 14, 12, 0);
    expect(checkPastWhen('2026-11-14 11:00', now)).toEqual({ at: new Date(2026, 10, 14, 11, 0) });
    expect(checkPastWhen('2026-11-14 12:05', now)).toEqual({ at: new Date(2026, 10, 14, 12, 5) });
    expect(checkPastWhen('2026-11-14 13:00', now)).toEqual({ error: expect.stringMatching(/in the future/) });
    expect(checkPastWhen('soon', now)).toEqual({ error: expect.stringMatching(/2026-11-14 15:05/) });
  });

  test('screenshot file names give the capture time', () => {
    const t = (n: string) => timeFromFileName(n)?.toString();
    expect(t('Screenshot_20261114-093012.png')).toBe(new Date(2026, 10, 14, 9, 30, 12).toString());
    expect(t('Screenshot_20261114_093012_Messages.jpg')).toBe(new Date(2026, 10, 14, 9, 30, 12).toString());
    expect(t('Screenshot 2026-11-14 at 09.30.12.png')).toBe(new Date(2026, 10, 14, 9, 30, 12).toString());
    expect(timeFromFileName('IMG_0042.jpg')).toBeNull();
    expect(timeFromFileName('Screenshot_20261340-093012.png')).toBeNull();
  });
});
