import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import countriesTopology from "world-atlas/countries-110m.json";

export interface CountryPolygon {
  id: string;
  name: string;
  rings: Array<Array<[number, number]>>;
}

interface CountryProperties {
  name?: string;
}

let cachedPolygons: CountryPolygon[] | null = null;

export function getWorldPolygons(): CountryPolygon[] {
  if (cachedPolygons) return cachedPolygons;

  const topology = countriesTopology as unknown as Topology<{
    countries: GeometryCollection<CountryProperties>;
  }>;
  const geo = feature(topology, topology.objects.countries);
  const polygons: CountryPolygon[] = [];

  for (const item of geo.features) {
    const geom = item.geometry;
    if (!geom) continue;
    const rings: Array<Array<[number, number]>> = [];
    if (geom.type === "Polygon") {
      for (const ring of geom.coordinates) {
        rings.push(ring.map(([lon, lat]) => [lon, lat] as [number, number]));
      }
    } else if (geom.type === "MultiPolygon") {
      for (const poly of geom.coordinates) {
        for (const ring of poly) {
          rings.push(ring.map(([lon, lat]) => [lon, lat] as [number, number]));
        }
      }
    }
    polygons.push({
      id: String(item.id ?? ""),
      name: item.properties?.name ?? "Unknown",
      rings
    });
  }

  cachedPolygons = polygons;
  return polygons;
}

// Equirectangular projection trimmed cleanly at [-60, 84] latitude to omit barren polar ice
export const MIN_LAT = -58;
export const MAX_LAT = 83;

export function projectGeo(
  lon: number,
  lat: number,
  width: number,
  height: number,
  zoom: number,
  panX: number,
  panY: number
): [number, number] {
  const clampedLat = Math.max(MIN_LAT, Math.min(MAX_LAT, lat));
  const mapAspect = 360 / (MAX_LAT - MIN_LAT);
  const padX = 28;
  const padY = 24;
  const availW = Math.max(100, width - padX * 2);
  const availH = Math.max(100, height - padY * 2);
  let drawW = availW;
  let drawH = drawW / mapAspect;
  if (drawH > availH) {
    drawH = availH;
    drawW = drawH * mapAspect;
  }
  const nx = (lon + 180) / 360 - 0.5;
  const ny = 0.5 - (clampedLat - MIN_LAT) / (MAX_LAT - MIN_LAT);
  return [width / 2 + nx * drawW * zoom + panX, height / 2 + ny * drawH * zoom + panY];
}
