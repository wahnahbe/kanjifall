import { describe, expect, it } from 'vitest';
import { LIST_VOICE_COMMAND, listVoiceLine } from './listVoiceLine';

describe('listVoiceLine', () => {
  it('says nothing of a list with no words', () => {
    expect(listVoiceLine(0, 0)).toBeNull();
  });

  it('says nothing when the silent words were not counted', () => {
    expect(listVoiceLine(12, undefined)).toBeNull();
  });

  it('says a spoken list is spoken, and gives no command', () => {
    expect(listVoiceLine(12, 0)).toBe('All 12 of its words have a voice.');
    expect(listVoiceLine(1, 0)).toBe('Its one word has a voice.');
    expect(listVoiceLine(12, 0)).not.toContain('npm');
  });

  it('counts the silent words and says how to give them a voice', () => {
    const some = listVoiceLine(12, 5)!;
    expect(some).toMatch(/^5 of its 12 words have no voice yet\. To make them one on this computer: /);
    expect(some).toContain(LIST_VOICE_COMMAND);
    expect(listVoiceLine(12, 1)).toMatch(/^1 of its 12 words has no voice yet\. To make it one /);
    expect(listVoiceLine(12, 12)).toMatch(/^None of its 12 words has a voice yet\. /);
    expect(listVoiceLine(1, 1)).toMatch(/^Its one word has no voice yet\. To make it one /);
  });

  it('speaks of lines not yet saved as "these"', () => {
    expect(listVoiceLine(3, 0, 'these')).toBe('All 3 of these words have a voice.');
    expect(listVoiceLine(3, 2, 'these')).toMatch(/^2 of these 3 words have no voice yet\. /);
    expect(listVoiceLine(1, 1, 'these')).toMatch(/^This word has no voice yet\. /);
    expect(listVoiceLine(1, 0, 'these')).toBe('This word has a voice.');
  });
});
