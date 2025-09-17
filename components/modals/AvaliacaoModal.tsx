// components/modals/AvaliacaoModal.tsx
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Image,
    Modal,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';

import { BRAND, THEME } from '@/constants/Colors';
import { auth } from '@/firebase';
import { useThemeColor } from '@/hooks/useThemeColor';
import { addAvaliacao } from '@/services/FirestoreService';

type PontoLite = { id: string; nome?: string; lat: number; lng: number };

type ItemState = {
  id: string;
  nome?: string;
  rating: number;         // 0..5
  comentario?: string;
  fotoUri?: string | null;
  visited: boolean;       // permitir ignorar um ponto
};

type Props = {
  visible: boolean;
  onClose: () => void;
  pontos: PontoLite[]; // paragens + destino
};

/** Helpers de feedback (integrados no modal) */
function thankUserForFeedback(count: number) {
  const s = count === 1 ? '' : 's';
  Alert.alert('Obrigado!', `Recebemos ${count} avaliação${s}. O seu feedback ajuda-nos a melhorar.`);
}
function showPartialFeedback(ok: number, fail: number) {
  const sOk = ok === 1 ? '' : 's';
  const sFail = fail === 1 ? '' : 's';
  Alert.alert(
    'Enviado parcialmente',
    `Guardámos ${ok} avaliação${sOk}, mas ${fail} falha${sFail} não seguiu. Pode tentar novamente.`
  );
}
/** Alerta específico + log no terminal */
function showSpecificErrorAlert(code?: string, message?: string) {
  let title = 'Ups…';
  let body = 'Não conseguimos enviar as suas avaliações. Verifique a ligação e tente novamente.';
  if (code === 'permission-denied') {
    body = 'Sem permissão para gravar avaliações. Verifique as regras do Firestore para a coleção /avaliacoes.';
  } else if (code === 'unauthenticated') {
    body = 'Sessão expirada. Inicie sessão novamente e tente outra vez.';
  } else if (code === 'unavailable') {
    body = 'Serviço indisponível ou offline. Tente novamente com a ligação ativa.';
  } else if (code === 'invalid-args') {
    body = 'Dados inválidos ao enviar a avaliação. Tente novamente.';
  }
  Alert.alert(title, body);
  // log detalhado no terminal
  console.error('[AvaliacaoModal] envio falhou', { code, message });
}

export const AvaliacaoModal: React.FC<Props> = ({ visible, onClose, pontos }) => {
  const router = useRouter();

  const text = useThemeColor('text');
  const muted = useThemeColor('textMuted');
  const border = useThemeColor('border');

  const initial = useMemo<ItemState[]>(
    () => pontos.map(p => ({ id: p.id, nome: p.nome, rating: 0, comentario: '', fotoUri: null, visited: true })),
    [pontos]
  );
  const [items, setItems] = useState<ItemState[]>(initial);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (visible) setItems(initial);
  }, [visible, initial]);

  const setField = (id: string, patch: Partial<ItemState>) => {
    setItems(prev => prev.map(i => (i.id === id ? { ...i, ...patch } : i)));
  };

  const pickPhoto = async (id: string) => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
    });
    if (!res.canceled && res.assets?.[0]?.uri) setField(id, { fotoUri: res.assets[0].uri });
  };

  const goReport = (pontoId: string) => {
    onClose();
    setTimeout(() => {
      router.push(`/UserScreens/report?id=${pontoId}`);
    }, 150);
  };

  const submit = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      showSpecificErrorAlert('unauthenticated', 'No current user');
      onClose();
      return;
    }
    if (sending) return;
    setSending(true);

    try {
      const visited = items.filter(i => i.visited);
      if (!visited.length) {
        onClose();
        return;
      }

      // monta payloads (se subires fotos, faz upload aqui e passa fotoUrl)
      const payloads = visited.map(i => ({
        pontoId: i.id,
        routeId: null,
        estado: 'limpo',                 // default porque removemos estados no UI
        rating: i.rating || null,
        comentario: i.comentario || null,
        fotoUrl: null,
        criadoPor: uid,
        criadoPorDisplay: null,
      }));

      // log de debug
      console.log('[AvaliacaoModal] a enviar avaliações…', { count: payloads.length, payloads });

      const results = await Promise.allSettled(
        payloads.map(async (payload, idx) => {
          try {
            const id = await addAvaliacao(payload);
            console.log('[AvaliacaoModal] addAvaliacao OK', { idx, id, payload });
            return id;
          } catch (e: any) {
            const code = e?.code ?? 'unknown';
            const message = e?.message ?? String(e);
            console.error('[AvaliacaoModal] addAvaliacao FAIL', { idx, code, message, payload });
            throw { code, message };
          }
        })
      );

      const ok = results.filter(r => r.status === 'fulfilled').length;
      const rejected = results.filter(r => r.status === 'rejected') as PromiseRejectedResult[];
      const fail = rejected.length;

      if (ok > 0 && fail === 0) {
        thankUserForFeedback(ok);
        onClose();
      } else if (ok > 0 && fail > 0) {
        const firstErr = (rejected[0]?.reason ?? {}) as { code?: string; message?: string };
        showPartialFeedback(ok, fail);
        console.error('[AvaliacaoModal] envio parcial — primeiro erro', firstErr);
        onClose();
      } else {
        const firstErr = (rejected[0]?.reason ?? {}) as { code?: string; message?: string };
        showSpecificErrorAlert(firstErr.code, firstErr.message);
      }
    } catch (err: any) {
      showSpecificErrorAlert(err?.code, err?.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: THEME.dark.bg, borderColor: border }]}>
          {/* Header */}
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: text }]}>Avaliar ecopontos da rota</Text>
            <TouchableOpacity onPress={onClose} disabled={sending}>
              <Ionicons name="close" size={22} color={text} />
            </TouchableOpacity>
          </View>

          {/* Intro */}
          <Text style={[styles.subtle, { color: muted }]}>
            Atribua uma classificação aos ecopontos que visitou. Se algo correu mal, reporte-nos.
          </Text>

          {/* Lista */}
          <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ paddingBottom: 12 }}>
            {items.map((i) => {
              const showReportHint = i.visited && i.rating > 0 && i.rating <= 2;
              return (
                <View key={i.id} style={[styles.card, { borderColor: border }]}>
                  <View style={styles.cardHeader}>
                    <Text style={[styles.itemTitle, { color: text }]} numberOfLines={2}>
                      {i.nome || i.id}
                    </Text>
                    <TouchableOpacity
                      onPress={() => setField(i.id, { visited: !i.visited })}
                      style={[
                        styles.visitToggle,
                        { backgroundColor: i.visited ? '#064e3b' : '#334155', borderColor: '#00000020' },
                      ]}
                    >
                      <Ionicons
                        name={i.visited ? 'checkmark-circle' : 'remove-circle-outline'}
                        size={16}
                        color="#fff"
                      />
                      <Text style={styles.visitToggleText}>{i.visited ? 'Visitado' : 'Ignorar'}</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Estrelas grandes */}
                  <View style={styles.starsRow}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <TouchableOpacity key={n} onPress={() => setField(i.id, { rating: n })} style={styles.starBtn}>
                        <Ionicons
                          name={n <= (i.rating || 0) ? 'star' : 'star-outline'}
                          size={28}
                          color={BRAND.star}
                        />
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* Dica / CTA para reportar problema (rating <= 2) */}
                  {showReportHint && (
                    <View style={styles.reportHint}>
                      <Ionicons name="alert-circle" size={18} color="#fcd34d" />
                      <Text style={styles.reportHintText}>
                        Reparou em algum problema? Por favor reporte a situação.
                      </Text>
                      <TouchableOpacity style={styles.reportBtn} onPress={() => goReport(i.id)}>
                        <Ionicons name="flag-outline" size={16} color="#000" />
                        <Text style={styles.reportBtnText}>Reportar problema</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* Comentário */}
                  <TextInput
                    placeholder="Comentário (opcional)"
                    placeholderTextColor="#9CA3AF"
                    value={i.comentario}
                    onChangeText={(v) => setField(i.id, { comentario: v })}
                    style={[styles.input, { borderColor: border, color: '#fff' }]}
                  />

                  {/* Foto opcional */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <TouchableOpacity onPress={() => pickPhoto(i.id)} style={styles.photoBtn}>
                      <Ionicons name="image" size={18} color="#fff" />
                      <Text style={{ color: '#fff', fontWeight: '800' }}>Adicionar foto</Text>
                    </TouchableOpacity>
                    {i.fotoUri ? (
                      <Image source={{ uri: i.fotoUri }} style={{ width: 44, height: 44, borderRadius: 8 }} />
                    ) : null}
                  </View>
                </View>
              );
            })}
          </ScrollView>

          {/* Footer */}
          <TouchableOpacity
            onPress={submit}
            disabled={sending}
            style={[
              styles.submitBtn,
              { backgroundColor: sending ? '#334155' : BRAND.primary, opacity: sending ? 0.8 : 1 },
            ]}
          >
            <Ionicons name="paper-plane" size={18} color="#fff" />
            <Text style={styles.submitText}>{sending ? 'A enviar…' : 'Enviar avaliação'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 10,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontWeight: '900', fontSize: 18 },
  subtle: { fontSize: 12, marginBottom: 2 },
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    backgroundColor: '#0b1220',
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  itemTitle: { fontWeight: '800', fontSize: 14, flex: 1, paddingRight: 8 },
  visitToggle: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  visitToggleText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  starsRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  starBtn: { padding: 4 },
  reportHint: {
    borderRadius: 10,
    padding: 10,
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: '#0f172a',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  reportHintText: { color: '#e2e8f0', flex: 1, fontSize: 12, lineHeight: 16 },
  reportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fde047',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  reportBtnText: { color: '#000', fontWeight: '900', fontSize: 12 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 10, marginTop: 4, marginBottom: 8 },
  photoBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#475569', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10 },
  submitBtn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10, marginTop: 4 },
  submitText: { color: '#fff', fontWeight: '900', fontSize: 16 },
});
