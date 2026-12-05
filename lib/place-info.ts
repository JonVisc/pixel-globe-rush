export type PlaceInfo = {
  lat: number;
  lon: number;
  displayName: string;
  surface: "land" | "water";
  country?: string;
  region?: string;
  locality?: string;
  neighborhood?: string;
  nearby?: string;
};
