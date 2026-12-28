import type { KeyboardEvent } from 'react';

/** 229: the key press only finishes or drops a Hangul syllable in the input method. */
export const isComposing = (event: KeyboardEvent): boolean => event.nativeEvent.isComposing || event.keyCode === 229;
