import MapView, { Callout, Marker, PROVIDER_GOOGLE } from "@/components/MapView";
import PesquisaModal from '@/components/modals/PesquisaModal';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

// 🔥 serviço Firestore
import { MAP_STYLE_DARK } from '@/constants/Map';
import { subscribeAvaliacaoResumo, subscribePontosRecolha, type PontoMarker } from '@/services/FirestoreService';

// ✅ hook de role
import { useMyRole } from '@/hooks/useMyRole';

const cores: Record<string, string> = {
  papel: '#2196F3',
  plastico: '#FFEB3B',
  vidro: '#4CAF50',
  pilhas: '#F44336',
  organico: '#795548',
  metal: '#9E9E9E',
  outros: '#9C27B0',
};

export default function HomeUser() {
  const router = useRouter();

  const [ecopontos, setEcopontos] = useState<PontoMarker[]>([]);
  const [pesquisaModal, setPesquisaModal] = useState(false);
  const [pesquisa, setPesquisa] = useState('');
  const [historico, setHistorico] = useState<string[]>([]);
  const [filtros, setFiltros] = useState({
    vidro: true,
    papel: true,
    plastico: true,
    metal: true,
    pilhas: true,
    organico: true,
    classificacao: 'todos',
  });

  // 👤 role via hook
  const { isModerator, isAdmin, loading } = useMyRole();

  useEffect(() => {
    const unsub = subscribePontosRecolha({
      statusEq: 'aprovado',
      onData: setEcopontos,
    });
    return () => unsub();
  }, []);

  const aplicarPesquisa = () => {
    if (pesquisa.trim() && !historico.includes(pesquisa.trim())) {
      setHistorico([pesquisa.trim(), ...historico]);
    }
    setPesquisaModal(false);
  };

  const filtrados = useMemo(() => {
    return ecopontos.filter((e) => {
      const nomeOk = e.nome.toLowerCase().includes(pesquisa.toLowerCase());
      const tipos = e.tipos?.length ? e.tipos : ['outros'];
      const algumTipoAtivo = tipos.some((t: string) => (filtros as any)[t] === true);
      const classOk =
        filtros.classificacao === 'todos' || (e.classificacao ?? 0) >= Number(filtros.classificacao);
      return nomeOk && algumTipoAtivo && classOk;
    });
  }, [ecopontos, pesquisa, filtros]);

  // 🔢 Média e contagem (cacheadas)
  const [medias, setMedias] = useState<Record<string, { avg: number; count: number }>>({});
  const ratingUnsubsRef = useRef<Record<string, () => void>>({});

  function ensureRatingSub(pontoId: string) {
    if (medias[pontoId] || ratingUnsubsRef.current[pontoId]) return;
    const unsub = subscribeAvaliacaoResumo(pontoId, ({ avg, count }) => {
      setMedias((prev) => ({
        ...prev,
        [pontoId]: { avg: Number.isFinite(avg) ? (avg as number) : 0, count: count ?? 0 },
      }));
    });
    ratingUnsubsRef.current[pontoId] = unsub;
  }

  // ✅ subscreve TODOS os pontos filtrados (limite de segurança) — garante média pronta no callout
  useEffect(() => {
    const LIMIT = 200; // ajusta consoante a escala do teu projeto
    filtrados.slice(0, LIMIT).forEach((p) => ensureRatingSub(p.id));
  }, [filtrados]);

  // cleanup total ao desmontar
  useEffect(() => {
    return () => {
      Object.values(ratingUnsubsRef.current).forEach((u) => {
        try { u(); } catch {}
      });
      ratingUnsubsRef.current = {};
    };
  }, []);

  const abrirDetalhes = (eco: PontoMarker) => {
    router.push({ pathname: '/UserScreens/detalhesEcoponto', params: { id: eco.id } });
  };

  const renderCirculosTipos = (eco: PontoMarker) => {
    const tipos = eco.tipos?.length ? eco.tipos : ['outros'];
    return (
      <View style={styles.circulosRow}>
        {tipos.map((t, idx) => (
          <View key={idx} style={[styles.circulo, { backgroundColor: cores[t] || cores.outros }]} />
        ))}
      </View>
    );
  };

  const renderEstrelas = (n: number | undefined) => {
    const val = typeof n === 'number' && isFinite(n) ? Math.max(0, Math.min(5, n)) : 0;
    const stars = [];
    for (let i = 1; i <= 5; i++) {
      const diff = val - i;
      const icon = diff >= 0 ? 'star' : diff > -1 && diff > -0.75 ? 'star-half' : 'star-outline';
      stars.push(<Ionicons key={i} name={icon as any} size={16} color="#FFA000" />);
    }
    return <View style={styles.estrelasRow}>{stars}</View>;
  };

  return (
    <View style={{ flex: 1 }}>
      {/* Barra de Pesquisa (abre modal) */}
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.searchBar} onPress={() => setPesquisaModal(true)}>
          <Ionicons name="search" size={20} color="#888" />
          <Text style={styles.searchPlaceholder}>
            {pesquisa ? pesquisa : 'Pesquisar um ponto de recolha...'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Mapa */}
      <MapView
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        initialRegion={{
          latitude: 41.805,
          longitude: -6.756,
          latitudeDelta: 0.02,
          longitudeDelta: 0.02,
        }}
        customMapStyle={MAP_STYLE_DARK}
      >
        {filtrados.map((e) => {
          const mediaObj = medias[e.id];
          const hasAvg = typeof mediaObj?.avg === 'number' && isFinite(mediaObj.avg);
          const avg = hasAvg
            ? mediaObj!.avg
            : (typeof e.classificacao === 'number' && isFinite(e.classificacao) ? e.classificacao : NaN);
          const count =
            typeof mediaObj?.count === 'number' && isFinite(mediaObj.count)
              ? mediaObj.count
              : (typeof (e as any).numAvaliacoes === 'number' ? (e as any).numAvaliacoes : 0);

          return (
            <Marker
              key={e.id}
              coordinate={{ latitude: e.latitude, longitude: e.longitude }}
            >
              <Callout
                // Evita conflitos de propagação; abre sempre os detalhes ao tocar no callout
                onPress={() => abrirDetalhes(e)}
                // Garante que a subscrição da média já ficou ativa ao iniciar o toque
                onPressIn={() => ensureRatingSub(e.id)}
                // Tooltips custom têm problemas de toque no Android; usa-os só no iOS (opcional) ou remove de todo
                tooltip={Platform.OS === 'ios' ? true : false}
              >
                <View style={styles.calloutCard}>
                  <Text style={styles.calloutTitle}>{e.nome}</Text>

                  {renderCirculosTipos(e)}

                  <View style={styles.classRow}>
                    {renderEstrelas(Number.isFinite(avg) ? avg : 0)}
                    <Text style={styles.classText}>
                      {' '}
                      {Number.isFinite(avg) ? avg.toFixed(1) : '–'}{' '}
                      <Text style={{ color: '#d0d0d0' }}>{`(${count || 0})`}</Text>
                    </Text>
                  </View>

                  {/* Mantém o botão por estética; já não dependemos dele para navegar */}
                  <View style={styles.infoBtn}>
                    <Ionicons name="information-circle" size={18} color="#fff" />
                    <Text style={styles.infoBtnText}>Detalhes</Text>
                  </View>
                </View>
              </Callout>
            </Marker>
          );
        })}
      </MapView>

      {/* Botão flutuante para criar novo ponto */}
      <TouchableOpacity style={styles.fab} onPress={() => router.push('/UserScreens/criarEcoponto')}>
        <Ionicons name="add" size={28} color="#fff" />
      </TouchableOpacity>

      {/* Botão Painel Moderador/Admin */}
      {!loading && (isModerator || isAdmin) && (
        <TouchableOpacity style={styles.modBtn} onPress={() => router.push('/ModScreens')}>
          <Text style={styles.modBtnText}>Painel de Moderador</Text>
        </TouchableOpacity>
      )}

      {/* Modal de Pesquisa */}
      <PesquisaModal
        visible={pesquisaModal}
        onClose={() => setPesquisaModal(false)}
        pesquisa={pesquisa}
        setPesquisa={setPesquisa}
        aplicarPesquisa={aplicarPesquisa}
        historico={historico}
        setHistorico={setHistorico}
        filtros={filtros}
        setFiltros={setFiltros}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    position: 'absolute',
    top: 60,
    left: 5,
    right: 5,
    paddingHorizontal: 10,
    zIndex: 1,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1f1f1f',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#3a3a3a',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  searchPlaceholder: { marginLeft: 8, color: '#bdbdbd', fontSize: 16 },

  calloutCard: {
    minWidth: 230,
    maxWidth: 260,
    backgroundColor: '#2a2a2a',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#3a3a3a',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 2,
  },
  calloutTitle: { fontSize: 16, fontWeight: '700', color: '#f2f2f2', marginBottom: 6 },
  circulosRow: { flexDirection: 'row', marginBottom: 6 },
  circulo: {
    width: 16,
    height: 16,
    borderRadius: 8,
    marginRight: 6,
    borderWidth: 1,
    borderColor: '#00000040',
  },
  classRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  estrelasRow: { flexDirection: 'row', marginRight: 6 },
  classText: { color: '#d0d0d0', fontWeight: '600' },
  infoBtn: {
    backgroundColor: '#2E7D32',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginTop: 8,
  },
  infoBtnText: { color: '#fff', fontWeight: '700', marginLeft: 6 },

  fab: {
    position: 'absolute',
    bottom: 120,
    right: 20,
    backgroundColor: '#2E7D32',
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 20,
    zIndex: 999,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },

  modBtn: {
    position: 'absolute',
    bottom: 110,
    left: 12,
    backgroundColor: '#2E7D32',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 16,
    elevation: 6,
    zIndex: 998,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  modBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
});
