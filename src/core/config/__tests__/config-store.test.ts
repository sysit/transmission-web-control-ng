import { describe, it, expect } from 'vitest';
import { pickConfigPatch } from '../config-store';

describe('pickConfigPatch', () => {
  it('keeps known keys and ignores unknown or missing ones', () => {
    expect(pickConfigPatch({ language: 'en', autoReload: false, somethingElse: 1 }))
      .toEqual({ language: 'en', autoReload: false });
  });

  // The store is persisted: a wrong-typed value that slips in crashes the app
  // (labels.filter is not a function) or stalls polling (refetchInterval NaN)
  // on every later load, with no way back except clearing localStorage.
  it('drops values whose type does not match the stored field', () => {
    expect(pickConfigPatch({
      labels: 'movies',
      autoReloadInterval: 'x',
      autoReload: 'no',
      showFreeSpace: 1,
      folderDictionary: 123,
    })).toEqual({});
  });

  it('accepts a label array and rejects one with malformed entries', () => {
    expect(pickConfigPatch({ labels: [{ name: 'movies', description: '', color: '#f00' }] }).labels)
      .toEqual([{ name: 'movies', description: '', color: '#f00' }]);
    expect(pickConfigPatch({ labels: [{ description: 'no name' }] })).toEqual({});
    expect(pickConfigPatch({ labels: ['movies'] })).toEqual({});
  });
});
