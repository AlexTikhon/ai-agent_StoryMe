import { describe, expect, it } from 'vitest';
import { MockCharacterProfileProvider } from './character-profile-provider';
import {
  buildCharacterSheetPrompt,
  buildImagePrompt,
  buildReferenceImagePrompt,
} from '../images/openai-image-generation-provider';
import { createCharacterVisualBible } from './character-visual-bible';
import { buildBookImagePrompt } from './image-prompt.builder';
import { PROMPT_VERSIONS } from './prompt-versions';
import { PROMPT_SPECS } from './prompt-specs';

async function bible() {
  const profile = await new MockCharacterProfileProvider().buildProfile({
    bookId: 'prompt-book',
    childName: 'Mia',
    childAge: 6,
    theme: 'space',
    language: 'en',
  });
  return { profile, bible: createCharacterVisualBible(profile) };
}

describe('canonical visual prompt flow', () => {
  it(`snapshots the character sheet prompt (${PROMPT_SPECS.characterReference.version}). Bump the prompt version in prompt-specs.ts (via prompt-versions.ts) for intended text changes.`, async () => {
    const { profile } = await bible();
    expect(buildCharacterSheetPrompt(profile)).toMatchSnapshot();
  });

  it(`snapshots the illustration prompts (${PROMPT_SPECS.pageImage.version}). Bump the prompt version in prompt-specs.ts (via prompt-versions.ts) for intended text changes.`, async () => {
    const value = await bible();
    const prompt = buildBookImagePrompt({
      bible: value.bible,
      scene: {
        kind: 'page',
        theme: 'space',
        summary: 'Mia opens the observatory door',
        action: 'Mia checks the moon map',
        location: 'the observatory',
        mood: 'quiet and curious',
        supportingDetails: ['a telescope', 'a glowing star chart'],
        wardrobeChange: 'a raincoat over her outfit',
      },
    });

    expect({
      generation: buildImagePrompt({ prompt }),
      editWithReference: buildReferenceImagePrompt({ prompt }),
    }).toMatchSnapshot();
  });

  it('uses the same immutable visual bible in the reference and page prompts', async () => {
    const value = await bible();
    const page = buildBookImagePrompt({
      bible: value.bible,
      scene: { kind: 'page', theme: 'space', summary: 'Mia opens the observatory door' },
    });
    const reference = buildCharacterSheetPrompt(value.profile);

    expect(Object.isFrozen(value.bible)).toBe(true);
    expect(page).toContain(value.bible.fingerprint);
    expect(reference).toContain(value.bible.fingerprint);
    expect(page).toContain(value.bible.protagonistName);
    expect(reference).toContain(value.bible.protagonistName);
  });

  it('keeps stable identity equal while page-specific scenes differ', async () => {
    const value = await bible();
    const first = buildBookImagePrompt({
      bible: value.bible,
      scene: { kind: 'page', theme: 'space', summary: 'Mia studies a moon map' },
    });
    const second = buildBookImagePrompt({
      bible: value.bible,
      scene: { kind: 'page', theme: 'space', summary: 'Mia repairs a tiny rover' },
    });
    const stable = (prompt: string) => prompt.split('[END STABLE CHARACTER IDENTITY]')[0];

    expect(stable(first)).toBe(stable(second));
    expect(first).toContain('moon map');
    expect(second).toContain('tiny rover');
    expect(first).not.toBe(second);
  });

  it('has explicit prompt versions and never serializes unresolved values', async () => {
    const value = await bible();
    const prompt = buildBookImagePrompt({
      bible: value.bible,
      scene: { kind: 'cover', theme: 'animals', summary: 'Mia greets a rabbit' },
    });

    expect(PROMPT_VERSIONS).toEqual({
      characterProfile: 'character-profile-v3',
      story: 'story-v3',
      storyRepair: 'story-repair-v2',
      characterReference: 'character-reference-v3',
      pageImage: 'page-image-v3',
    });
    expect(prompt).not.toMatch(/undefined|\[object Object\]|raw secret/iu);
  });
});
