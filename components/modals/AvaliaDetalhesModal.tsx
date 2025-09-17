// components/modals/AvaliacoesModal.tsx
import { BRAND, THEME } from '@/constants/Colors';
import { useThemeColor } from '@/hooks/useThemeColor';
import {
    subscribeAvaliacoesByPonto,
    subscribeUserById,
    type AvaliacaoDoc
} from '@/services/FirestoreService';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Modal,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View
} from 'react-native';

type Props = {
  visible: boolean;
  onClose: () => void;
  pontoId: string;
  pontoNome?: string;
};

const StarRow: React.FC<{ value?: number | null; size?: number }> = ({ value, size = 14 }) => {
  const v = typeof value === 'number' && isFinite(value) ? Math.max(0, Math.min(5, value)) : 0;
  return (
    <View style={{ flexDirection: 'row' }}>
      {[1,2,3,4,5].map(i => (
        <Ionicons key={i} name={i <= v ? 'star' : 'star-outline'} size={size} color={BRAND.star} />
      ))}
    </View>
  );
};

function initialsFrom(name?: string) {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map(p => p[0]?.toUpperCase()).join('') || 'U';
}

export const AvaliacoesModal: React.FC<Props> = ({ visible, onClose, pontoId, pontoNome }) => {
  const text = useThemeColor('text');
  const muted = useThemeColor('textMuted');
  const border = useThemeColor('border');

  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<AvaliacaoDoc[]>([]);
  const [nameMap, setNameMap] = useState<Record<string, string>>({}); // uid -> nome

  useEffect(() => {
    if (!visible || !pontoId) return;
    setLoading(true);
    const unsub = subscribeAvaliacoesByPonto(pontoId, (list) => {
      setRows(list);
      setLoading(false);
    }, 200);
    return () => unsub();
  }, [visible, pontoId]);

  // Buscar nomes para avaliações que não tenham criadoPorDisplay
  useEffect(() => {
    if (!visible || rows.length === 0) return;
    const missingUids = Array.from(
      new Set(
        rows
          .filter(r => !r.criadoPorDisplay && r.criadoPor)
          .map(r => r.criadoPor)
      )
    ).filter(uid => !nameMap[uid!]);

    if (missingUids.length === 0) return;

    const unsubs = missingUids.map(uid =>
      subscribeUserById(uid!, (u) => {
        setNameMap(prev => ({ ...prev, [uid!]: u?.nome || 'Utilizador' }));
      })
    );
    return () => unsubs.forEach(u => u());
  }, [visible, rows, nameMap]);

  const headerTitle = useMemo(
    () => (pontoNome ? `Avaliações — ${pontoNome}` : 'Avaliações'),
    [pontoNome]
  );

  const formatDate = (ts: any) => {
    try {
      const d: Date =
        ts?.toDate ? ts.toDate() :
        (ts?.seconds ? new Date(ts.seconds * 1000) :
        (ts instanceof Date ? ts : new Date()));
      return new Intl.DateTimeFormat('pt-PT', {
        year: 'numeric', month: 'short', day: '2-digit',
        hour: '2-digit', minute: '2-digit'
      }).format(d);
    } catch {
      return '';
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: THEME.dark.bg, borderColor: border }]}>
          {/* Header */}
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: text }]} numberOfLines={2}>{headerTitle}</Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color={text} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={{ padding: 16, alignItems: 'center' }}>
              <ActivityIndicator />
              <Text style={{ color: muted, marginTop: 8 }}>A carregar avaliações…</Text>
            </View>
          ) : rows.length === 0 ? (
            <View style={{ padding: 16 }}>
              <Text style={{ color: muted, textAlign: 'center' }}>
                Ainda não existem avaliações para este ecoponto.
              </Text>
            </View>
          ) : (
            <ScrollView style={{ maxHeight: 560 }} contentContainerStyle={{ paddingBottom: 10 }}>
              {rows.map((r) => {
                const displayName = r.criadoPorDisplay || nameMap[r.criadoPor] || 'Utilizador';
                const initials = initialsFrom(displayName);
                return (
                  <View key={r.id} style={[styles.item, { borderColor: border }]}>
                    {/* Linha topo: avatar + nome + data */}
                    <View style={styles.topRow}>
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{initials}</Text>
                      </View>
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={[styles.user, { color: text }]} numberOfLines={1}>
                          {displayName}
                        </Text>
                        <Text style={{ color: muted, fontSize: 12 }}>{formatDate((r as any).dataCriacao)}</Text>
                      </View>
                      {r.estado ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{r.estado.toUpperCase()}</Text>
                        </View>
                      ) : null}
                    </View>

                    {/* Rating */}
                    <View style={{ marginTop: 8 }}>
                      <StarRow value={r.rating} size={16} />
                    </View>

                    {/* Comentário */}
                    {!!r.comentario && (
                      <Text style={[styles.comment, { color: text }]}>{r.comentario}</Text>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex:1, backgroundColor:'rgba(0,0,0,0.5)', justifyContent:'flex-end' },
  sheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderTopWidth: 1, padding: 12, gap: 8 },
  sheetHeader: { flexDirection:'row', alignItems:'center', justifyContent:'space-between' },
  sheetTitle: { fontWeight:'900', fontSize: 16, flex: 1, paddingRight: 8 },

  item: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 10, backgroundColor: '#0b1220' },
  topRow: { flexDirection:'row', alignItems:'center' },

  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#1f2937', alignItems:'center', justifyContent:'center', borderWidth: 1, borderColor: '#111827' },
  avatarText: { color:'#e5e7eb', fontWeight:'900' },

  user: { fontWeight:'800', fontSize: 14 },
  comment: { marginTop: 8, fontSize: 14, lineHeight: 19 },

  badge: { backgroundColor: '#1f2937', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: '#111827' },
  badgeText: { color: '#e5e7eb', fontWeight:'800', fontSize: 10, letterSpacing: 0.5 },
});
