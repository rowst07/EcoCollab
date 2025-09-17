// app/UserScreens/planeadorRota.tsx
import MapView, {
  Callout,
  Marker,
  Polyline,
  PROVIDER_GOOGLE,
  type MapViewRef,
} from '@/components/MapView';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Dimensions,
  LayoutChangeEvent,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';

import { BRAND, THEME } from '@/constants/Colors';
import { MAP_STYLE_DARK } from '@/constants/Map';
import { useThemeColor } from '@/hooks/useThemeColor';
import { useRoutePlanner } from '@/services/RoutePlannerContext';

import { AvaliacaoModal } from '@/components/modals/AvaliacaoModal';
import { StopPickerModal } from '@/components/modals/StopPickerModal';
import { RouteKPIs } from '@/components/routes/RouteKPIs';
import { StopList } from '@/components/routes/StopList';
import { TransportToggle } from '@/components/routes/TransportToggle';
import { subscribePontosRecolha, type PontoMarker } from '@/services/FirestoreService';
import * as LocTracker from '@/services/LocationTracker';
import * as NotificationsSvc from '@/services/Notifications';

const { height: SCREEN_H } = Dimensions.get('window');

// ---------- helpers: fit robusto, anti-outlier e traço dinâmico ----------

function buildFitPoints(args: {
  origin?: { lat:number; lng:number };
  destination?: { lat:number; lng:number };
  stops: { lat:number; lng:number }[];
  coords?: { latitude:number; longitude:number }[];
}) {
  const base: { latitude:number; longitude:number }[] = [];
  if (args.origin) base.push({ latitude: args.origin.lat, longitude: args.origin.lng });
  if (args.destination) base.push({ latitude: args.destination.lat, longitude: args.destination.lng });
  args.stops.forEach(s => base.push({ latitude: s.lat, longitude: s.lng }));
  if (args.coords?.length) {
    const filtered = args.coords.filter(c => Number.isFinite(c.latitude) && Number.isFinite(c.longitude));
    const maxPts = 200;
    const step = Math.max(1, Math.ceil(filtered.length / maxPts));
    for (let i = 0; i < filtered.length; i += step) base.push(filtered[i]);
    if (filtered.length) base.push(filtered[filtered.length - 1]);
  }
  const seen = new Set<string>();
  return base.filter(p => {
    const k = `${p.latitude.toFixed(6)}|${p.longitude.toFixed(6)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const EARTH_R = 6371;
function kmDistance(a:{latitude:number;longitude:number}, b:{latitude:number;longitude:number}) {
  const toRad = (d:number)=> (d*Math.PI)/180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const la1 = toRad(a.latitude), la2 = toRad(b.latitude);
  const s = Math.sin(dLat/2)**2 + Math.cos(la1)*Math.cos(la2)*Math.sin(dLng/2)**2;
  return 2*EARTH_R*Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Remove outliers e valida; depois reinsere origem/destino para garantir visibilidade. */
function sanitizePoints(
  pts: {latitude:number;longitude:number}[],
  mustKeep: {latitude:number;longitude:number}[] = []
) {
  const valid = pts.filter(p =>
    Number.isFinite(p.latitude) && Number.isFinite(p.longitude) &&
    Math.abs(p.latitude) <= 85 && Math.abs(p.longitude) <= 180 &&
    !(p.latitude === 0 && p.longitude === 0)
  );
  if (valid.length <= 2) return [...mustKeep, ...valid];

  const cx = valid.reduce((s,p)=>s+p.latitude,0)/valid.length;
  const cy = valid.reduce((s,p)=>s+p.longitude,0)/valid.length;
  const center = { latitude: cx, longitude: cy };
  const THRESH_KM = 120;
  const filtered = valid.filter(p => kmDistance(center, p) <= THRESH_KM);

  const merged = [...mustKeep, ...filtered];
  const seen = new Set<string>();
  return merged.filter(p => {
    const k = `${p.latitude.toFixed(6)}|${p.longitude.toFixed(6)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Região com limites de zoom rígidos e compensação pela aba inferior. */
const MIN_DELTA = 0.035;
const MAX_DELTA = 0.18;
function regionForPoints(
  pts: { latitude:number; longitude:number }[],
  extraBottomPx = 0,
  screenH = SCREEN_H
) {
  let minLat = pts[0].latitude, maxLat = pts[0].latitude;
  let minLng = pts[0].longitude, maxLng = pts[0].longitude;
  for (const p of pts) {
    minLat = Math.min(minLat, p.latitude);
    maxLat = Math.max(maxLat, p.latitude);
    minLng = Math.min(minLng, p.longitude);
    maxLng = Math.max(maxLng, p.longitude);
  }
  const margin = 1.08;
  const vPadFactor = 1 + Math.min(0.35, extraBottomPx / screenH);
  const latDelta = Math.min(Math.max((maxLat - minLat) * margin * vPadFactor, MIN_DELTA), MAX_DELTA);
  const lngDelta = Math.min(Math.max((maxLng - minLng) * margin, MIN_DELTA), MAX_DELTA);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: latDelta,
    longitudeDelta: lngDelta,
  };
}

function widthForDelta(latDelta: number | undefined) {
  if (!latDelta || !Number.isFinite(latDelta)) return { inner: 6, mid: 8, outer: 10 };
  const scale = Math.max(0.7, Math.min(1.4, 0.5 / latDelta));
  const inner = Math.round(4 * scale);
  const mid   = Math.round(inner + 2);
  const outer = Math.round(mid + 2);
  return {
    inner: Math.min(Math.max(inner, 3), 9),
    mid:   Math.min(Math.max(mid,   5), 12),
    outer: Math.min(Math.max(outer, 7), 15),
  };
}

const BigPin: React.FC<{ color?: string }> = ({ color = '#EAB308' }) => (
  <View style={{ alignItems: 'center' }}>
    <View
      style={{
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: color,
        borderWidth: 3,
        borderColor: '#fff',
        shadowColor: '#000',
        shadowOpacity: 0.5,
        shadowRadius: 8,
        elevation: 12,
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: 10,
          backgroundColor: '#fff',
          opacity: 0.95,
          borderWidth: 2,
          borderColor: color,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <Ionicons name="add-circle" size={16} color={color} style={{ opacity: 0.85 }} />
      </View>
    </View>
  </View>
);

const MarkerBubble = ({ label, bg = '#000' }: { label: string; bg?: string }) => (
  <View
    style={{
      backgroundColor: bg,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: '#0008',
    }}
  >
    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{label}</Text>
  </View>
);

// -------- componente --------

export default function PlaneadorRota() {
  const router = useRouter();
  const { state, setMode, setOriginToCurrent, addStop, removeStop, resetRoute } = useRoutePlanner();

  const text = useThemeColor('text');
  const muted = useThemeColor('textMuted');
  const border = useThemeColor('border');

  const mapRef = useRef<MapViewRef>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [evaOpen, setEvaOpen] = useState(false);

  // 👇 novo flag: só mostra “Concluir rota” depois de enviar para o mapa
  const [hasSentToMap, setHasSentToMap] = useState(false);

  const [bottomH, setBottomH] = useState(0);
  const [currentLatDelta, setCurrentLatDelta] = useState<number | undefined>(undefined);

  // modo predefinido
  useEffect(() => { setMode('driving'); }, []);

  // destino memo p/ não “piscar”
  const destRef = useRef<{ id: string; lat: number; lng: number; nome?: string } | null>(null);
  useEffect(() => { if (state.destination) destRef.current = state.destination; }, [state.destination]);

  // esconder pins imediatamente após click (anti-flicker)
  const localHiddenIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    const still = new Set(state.stops.map(s => s.id));
    [...localHiddenIds.current].forEach(id => { if (!still.has(id)) localHiddenIds.current.delete(id); });
  }, [state.stops]);

  // todos os ecopontos
  const [pontos, setPontos] = useState<PontoMarker[]>([]);
  useEffect(() => {
    const unsub = subscribePontosRecolha({
      statusEq: 'aprovado',
      onData: (list) => {
        setPontos(
          list.filter(
            (p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude)
          )
        );
      },
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    setOriginToCurrent().catch(() => Alert.alert('Localização', 'Ativa a localização para iniciar a rota.'));
  }, []);

  // limpa rota ao sair
  useEffect(() => () => { resetRoute?.(); }, []);

  /** Ajusta a vista garantindo origem/destino */
  const fitRoute = () => {
    const mustKeep: {latitude:number;longitude:number}[] = [];
    if (state.origin) mustKeep.push({ latitude: state.origin.lat, longitude: state.origin.lng });
    const d = state.destination || destRef.current;
    if (d) mustKeep.push({ latitude: d.lat, longitude: d.lng });

    const raw = buildFitPoints({
      origin: state.origin,
      destination: d || undefined,
      stops: state.stops,
      coords: state.coords,
    });
    const pts = sanitizePoints(raw, mustKeep);
    if (!mapRef.current || pts.length === 0) return;

    if (pts.length === 1) {
      mapRef.current.animateToRegion({ ...pts[0], latitudeDelta: 0.06, longitudeDelta: 0.06 }, 450);
      return;
    }
    const region = regionForPoints(pts, bottomH);
    mapRef.current.animateToRegion(region, 500);
  };

  // recentra quando muda
  useEffect(() => { fitRoute(); }, [state.origin, state.destination, state.stops, state.coords, bottomH]);

  const onRegionChangeComplete = (region: any) => {
    if (region?.latitudeDelta && isFinite(region.latitudeDelta)) setCurrentLatDelta(region.latitudeDelta);
  };

  const orderedStops = useMemo(() => {
    const order = state.waypointOrder;
    const N = state.stops.length;
    const valid = Array.isArray(order) && order.length === N && order.every(i => Number.isInteger(i) && i >= 0 && i < N);
    return valid ? order.map(i => state.stops[i]) : state.stops;
  }, [state.stops, state.waypointOrder]);

  const hasRouteReady = !!state.coords?.length;

  const handlePickStop = (p: { id: string; nome?: string; lat: number; lng: number }) => {
    if (state.destination?.id === p.id || state.stops.some(s => s.id === p.id)) {
      Alert.alert('Já adicionado', 'Esse ecoponto já faz parte da rota.');
      return;
    }
    localHiddenIds.current.add(p.id); // 👈 anti-flicker
    addStop({ id: p.id, nome: p.nome, lat: p.lat, lng: p.lng });
  };

  const onBottomLayout = (e: LayoutChangeEvent) => setBottomH(Math.ceil(e.nativeEvent.layout.height));

  const stopIdSet = useMemo(() => new Set(state.stops.map(s => s.id)), [state.stops]);
  const destId = state.destination?.id || destRef.current?.id;
  const isNearAnyTripPoint = (lat:number, lng:number) => {
    const here = { latitude: lat, longitude: lng };
    const NEAR_KM = 0.1; // 100m
    if (state.origin && kmDistance(here, { latitude: state.origin.lat, longitude: state.origin.lng }) <= NEAR_KM) return true;
    const d = state.destination || destRef.current;
    if (d && kmDistance(here, { latitude: d.lat, longitude: d.lng }) <= NEAR_KM) return true;
    for (const s of state.stops) if (kmDistance(here, { latitude: s.lat, longitude: s.lng }) <= NEAR_KM) return true;
    return false;
  };

  // ------- envio p/ app externa + notificação + tracking leve -------

  function parseDurationToMinutes(label?: string): number | null {
    if (!label) return null;
    // Exemplos: "12 min" | "1 h 5 min"
    const h = /(\d+)\s*h/.exec(label)?.[1];
    const m = /(\d+)\s*min/.exec(label)?.[1];
    const mins = (h ? parseInt(h,10)*60 : 0) + (m ? parseInt(m,10) : 0);
    return Number.isFinite(mins) && mins > 0 ? mins : null;
  }

  const sendToExternalMaps = async () => {
    const destToUse = state.destination || destRef.current;
    if (!state.origin || !destToUse) {
      Alert.alert('Rota incompleta', 'Define origem e destino.');
      return;
    }
    try {
      const org = `${state.origin.lat},${state.origin.lng}`;
      const dst = `${destToUse.lat},${destToUse.lng}`;
      const wps = orderedStops.map(w => `${w.lat},${w.lng}`);
      const isWalking = state.mode === 'walking';

      // ✅ Forçar WALKING → Google Maps (iOS & Android)
      if (isWalking) {
        const path = ['https://www.google.com/maps/dir', encodeURIComponent(org), ...wps.map(encodeURIComponent), encodeURIComponent(dst)].join('/');
        const webUrl = `${path}/?travelmode=walking`;
        const gScheme = ['comgooglemaps://?saddr=', encodeURIComponent(org), '&daddr=', encodeURIComponent(dst), '&directionsmode=walking'].join('');
        const canG = await Linking.canOpenURL('comgooglemaps://');
        await Linking.openURL(canG ? gScheme : webUrl);
      } else {
        // Driving
        const base = 'https://www.google.com/maps/dir/?api=1';
        const qs = [
          `origin=${encodeURIComponent(org)}`,
          `destination=${encodeURIComponent(dst)}`,
          wps.length ? `waypoints=${encodeURIComponent(wps.join('|'))}` : '',
          `travelmode=driving`,
          'dir_action=navigate',
        ].filter(Boolean).join('&');
        await Linking.openURL(`${base}&${qs}`);
      }

      // Notificação local pelo ETA (+ 5 min) e tracking leve
      const mins = parseDurationToMinutes(state.totalDurationText) ?? 15;
      await NotificationsSvc.ensurePermissions();
      await NotificationsSvc.scheduleETA(mins + 5, 'Avaliar ecopontos', 'Conseguiu concluir o trajeto? Toque para avaliar.');

      const stopTracking = await LocTracker.startProximityWatcher(
        { latitude: destToUse.lat, longitude: destToUse.lng },
        80,
        () => { setEvaOpen(true); stopTracking?.(); }
      );

      const startedAt = Date.now();
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') {
          const elapsedMin = (Date.now() - startedAt) / 60000;
          if (elapsedMin >= mins) setEvaOpen(true);
        }
      });

      // 👇 marca que já enviou — isto habilita o botão "Concluir rota"
      setHasSentToMap(true);

      // opcional: devolver cleanup para sub
      return () => sub.remove();
    } catch (e:any) {
      Alert.alert('Navegação', e?.message ?? 'Não foi possível abrir o mapa.');
    }
  };

  const W = widthForDelta(currentLatDelta);
  const destToShow = state.destination || destRef.current;

  return (
    <View style={[styles.container]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={26} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Planeador de Rota</Text>
        <TouchableOpacity onPress={() => { resetRoute?.(); setHasSentToMap(false); }}>
          <Ionicons name="trash-outline" size={22} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* Controlo superior */}
      <View style={[styles.controls, { borderColor: border, backgroundColor: THEME.dark.bg }]}>
        <View style={styles.topRow}>
          <TransportToggle value={state.mode} onChange={setMode} />
          <RouteKPIs distance={state.totalDistanceText} duration={state.totalDurationText} mutedColor={muted} textColor={text} />
        </View>
        <View style={styles.row}>
          <TouchableOpacity style={[styles.cta, { backgroundColor: BRAND.primary }]} onPress={() => setPickerOpen(true)}>
            <Ionicons name="add-circle-outline" size={18} color="#fff" />
            <Text style={styles.ctaText}>Adicionar paragem</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.cta, { backgroundColor: BRAND.primary }]} onPress={fitRoute}>
            <Ionicons name="contract-outline" size={18} color="#fff" />
            <Text style={styles.ctaText}>Ajustar mapa</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Mapa */}
      <MapView
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_GOOGLE}
        customMapStyle={MAP_STYLE_DARK}
        rotateEnabled={false}
        pitchEnabled={false}
        showsCompass={false}
        onRegionChangeComplete={onRegionChangeComplete}
        initialRegion={{
          latitude: state.origin?.lat ?? 38.72,
          longitude: state.origin?.lng ?? -9.13,
          latitudeDelta: 0.1,
          longitudeDelta: 0.1,
        }}
      >
        {/* Origem */}
        {state.origin && (
          <Marker
            coordinate={{ latitude: state.origin.lat, longitude: state.origin.lng }}
            title="Origem"
            tracksViewChanges
            anchor={{ x: 0.5, y: 1 }}
          >
            <MarkerBubble label="Origem" bg="#2563eb" />
          </Marker>
        )}

        {/* Ecopontos (oculta se já no trajeto por id/proximidade ou se clicado agora) */}
        {pontos.map((p) => {
          if (localHiddenIds.current.has(p.id)) return null;
          if (stopIdSet.has(p.id)) return null;
          if (destId && p.id === destId) return null;
          if (isNearAnyTripPoint(p.latitude, p.longitude)) return null;
          return (
            <Marker
              key={p.id}
              coordinate={{ latitude: p.latitude, longitude: p.longitude }}
              tracksViewChanges={false}
              anchor={{ x: 0.5, y: 1 }}
            >
              <BigPin />
              <Callout onPress={() => handlePickStop({ id: p.id, nome: p.nome, lat: p.latitude, lng: p.longitude })}>
                <View style={{ minWidth: 200 }}>
                  <Text style={{ fontWeight: '800' }}>{p.nome}</Text>
                  {p.morada ? <Text numberOfLines={1} style={{ opacity: 0.8 }}>{p.morada}</Text> : null}
                  <View style={{ marginTop: 8, backgroundColor: BRAND.primary, paddingVertical: 8, borderRadius: 10, alignItems: 'center' }}>
                    <Text style={{ color: '#fff', fontWeight: '800' }}>Adicionar paragem</Text>
                  </View>
                </View>
              </Callout>
            </Marker>
          );
        })}

        {/* Paragens (número atualiza) */}
        {orderedStops.map((s, idx) => (
          <Marker
            key={`${s.id}-${idx}`}
            coordinate={{ latitude: s.lat, longitude: s.lng }}
            title={s.nome || `Paragem ${idx + 1}`}
            tracksViewChanges
          >
            <MarkerBubble label={`${idx + 1}`} bg="#f59e0b" />
          </Marker>
        ))}

        {/* Destino (sempre visível) */}
        {destToShow && (
          <Marker
            coordinate={{ latitude: destToShow.lat, longitude: destToShow.lng }}
            title={destToShow.nome || 'Destino'}
            tracksViewChanges
          >
            <MarkerBubble label="Dest" bg="#16a34a" />
          </Marker>
        )}

        {/* Rota */}
        {hasRouteReady && (
          <>
            <Polyline coordinates={state.coords!} strokeWidth={widthForDelta(currentLatDelta).outer} strokeColor="rgba(0,0,0,0.95)" geodesic zIndex={1} />
            <Polyline coordinates={state.coords!} strokeWidth={widthForDelta(currentLatDelta).mid}   strokeColor="rgba(255,255,255,0.85)" geodesic zIndex={2} />
            <Polyline coordinates={state.coords!} strokeWidth={widthForDelta(currentLatDelta).inner} strokeColor={BRAND.primary} geodesic zIndex={3} />
          </>
        )}
      </MapView>

      {/* Aba inferior */}
      <View onLayout={onBottomLayout} style={[styles.bottomPanel, { backgroundColor: THEME.dark.bg, borderColor: border }]}>
        <StopList origin={state.origin} stops={orderedStops} destination={destToShow || null} onRemoveStop={(id) => removeStop(id)} />

        {/* Enviar para o mapa */}
        <TouchableOpacity
          style={[styles.finishBtn, { backgroundColor: BRAND.primary, opacity: destToShow ? 1 : 0.5 }]}
          onPress={sendToExternalMaps}
          disabled={!destToShow}
        >
          <Ionicons name="map-outline" size={20} color="#fff" />
          <Text style={styles.finishText}>Enviar para o mapa</Text>
        </TouchableOpacity>

        {/* 👇 NOVO: Concluir rota — só aparece depois de enviar para o mapa */}
        {hasSentToMap && (
          <TouchableOpacity
            style={[styles.finishBtn, { backgroundColor: '#16a34a' }]}
            onPress={() => setEvaOpen(true)}
          >
            <Ionicons name="checkmark-done-outline" size={20} color="#fff" />
            <Text style={styles.finishText}>Concluir rota</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Modal de paragens */}
      <StopPickerModal
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(p) => { handlePickStop(p); setPickerOpen(false); }}
        excludeIds={[...state.stops.map(s => s.id), destToShow?.id].filter(Boolean) as string[]}
      />

      {/* Modal de avaliação */}
      {destToShow && (
        <AvaliacaoModal
          visible={evaOpen}
          onClose={() => setEvaOpen(false)}
          pontos={[...orderedStops, destToShow].map(p => ({ id: p.id, nome: (p as any).nome, lat: p.lat, lng: p.lng }))}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.dark.bg },
  header: {
    backgroundColor: '#000',
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 52,
    paddingBottom: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderColor: '#111',
    gap: 12,
  },
  headerTitle: { color: '#fff', fontSize: 18, fontWeight: '800', flex: 1, textAlign: 'center' },
  controls: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, gap: 8 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10 },
  ctaText: { color: '#fff', fontWeight: '800' },
  map: { flex: 1 },
  bottomPanel: { borderTopWidth: 1, padding: 12, gap: 8 },
  finishBtn: { marginTop: 6, borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 },
  finishText: { color: '#fff', fontWeight: '900', fontSize: 16 },
});
