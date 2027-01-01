// Shared motion tokens. Subtle, fast tweens with ease-out.

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/** Position and state movement. */
export const TRANSITION_FAST = { duration: 0.18, ease: EASE_OUT } as const;

/** Icon swaps and rotations. */
export const TRANSITION_SWAP = { duration: 0.16, ease: EASE_OUT } as const;
