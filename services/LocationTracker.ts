import * as Location from 'expo-location';

type Coord = { latitude: number; longitude: number };

function toRad(d:number){return (d*Math.PI)/180;}
function kmDistance(a:Coord, b:Coord) {
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const la1 = toRad(a.latitude), la2 = toRad(b.latitude);
  const s = Math.sin(dLat/2)**2 + Math.cos(la1)*Math.cos(la2)*Math.sin(dLng/2)**2;
  return 2*6371*Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Inicia um watcher simples e chama onArrive quando dentro de 'radiusMeters'. */
export async function startProximityWatcher(
  target: Coord,
  radiusMeters: number,
  onArrive: () => void
): Promise<() => void> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return () => {};

  let stopped = false;
  const sub = await Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.Balanced,
      distanceInterval: 25, // m
      timeInterval: 10000,  // ms
    },
    (pos) => {
      if (stopped) return;
      const here = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      const dKm = kmDistance(here, target);
      if (dKm * 1000 <= radiusMeters) {
        onArrive?.();
      }
    }
  );

  return () => { stopped = true; sub?.remove(); };
}
