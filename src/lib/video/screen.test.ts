import { describe, expect, it } from 'vitest';
import { MAX_SCREEN_BYTES, MAX_SCREEN_SEC, pickScreenMime, screenErrorText, screenProblem } from './screen';

describe('screen recording helpers', () => {
  it('refuses empty, too short, too long and too big recordings with a reason', () => {
    expect(screenProblem(0.2, 1000)).toMatch(/too short/);
    expect(screenProblem(NaN, 1000)).toMatch(/too short/);
    expect(screenProblem(MAX_SCREEN_SEC + 1, 1000)).toMatch(/longer than/);
    expect(screenProblem(10, 0)).toMatch(/empty/);
    expect(screenProblem(10, MAX_SCREEN_BYTES + 1)).toMatch(/too big/);
    expect(screenProblem(10, 5_000_000)).toBeNull();
    expect(screenProblem(MAX_SCREEN_SEC, MAX_SCREEN_BYTES)).toBeNull();
  });
  it('picks the first container the browser can record', () => {
    expect(pickScreenMime(t => t === 'video/webm')).toEqual({ mime: 'video/webm', ext: 'webm' });
    expect(pickScreenMime(t => t === 'video/mp4')).toEqual({ mime: 'video/mp4', ext: 'mp4' });
    expect(pickScreenMime(t => t.startsWith('video/webm;codecs=vp9'))?.ext).toBe('webm');
    expect(pickScreenMime(() => false)).toBeNull();
  });
  it('turns the ways sharing fails into plain words', () => {
    expect(screenErrorText({ name: 'NotAllowedError' })).toMatch(/cancelled or blocked/);
    expect(screenErrorText({ name: 'NotFoundError' })).toMatch(/nothing to share/);
    expect(screenErrorText({ name: 'NotReadableError' })).toMatch(/could not read/);
    expect(screenErrorText({ name: 'AbortError' })).toMatch(/interrupted/);
    expect(screenErrorText(new Error('boom'))).toBe('boom');
    expect(screenErrorText(undefined)).toBe('Screen recording failed.');
  });
});
