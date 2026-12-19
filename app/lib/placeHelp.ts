// One reading of how a customer described a delivery place (see lib/server/placeHelp.ts).
export type PlaceGuess = {
  /** The place as the customer would recognise it. */
  title: string;
  /** A delivery line in the customer's words, for "Street address or landmark". */
  addressLine: string;
  /** Sub-city or area, or "". */
  subCity: string;
  /** One of the cities Mesob delivers to. */
  city: string;
  /** Where to put the pin, or null when nobody knows: the customer taps the map. */
  point: { latitude: number; longitude: number } | null;
  /** True: the point is the place found on the map. False: Gemini's estimate, to check. */
  onMap: boolean;
};

export const placeTextLimits = { min: 3, max: 300 } as const;
