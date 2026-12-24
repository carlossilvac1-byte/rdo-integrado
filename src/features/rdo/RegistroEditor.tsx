import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Aviso, Botao, Carregando, Modal } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { textoI18n } from '@/i18n';
import { obterVersao, urlsAssinadas } from '@/lib/dados';
import { mensagemDeErro } from '@/lib/erros';
import { limparOcultos, validar, type Campo, type Dados } from '@/lib/esquema';
import { podeNaArea } from '@/lib/permissions';
import { supabase } from '@/lib/supabase';
import { bancoLocal } from '@/offline/db';
import { prepararArquivo } from '@/offline/fotos';
import { useCadastros, useEstruturas, useFluxos, useLocais, useRdoDia, useRegistrosServidor } from './hooks';
import { fluxoVigente } from '@/lib/fluxos';
import { RenderizadorFormulario, type ArquivoExibido } from './RenderizadorFormulario';
import { sincronizarAgora } from './sincronizarAgora';
import { areaEditavel } from './status';

export default function RegistroEditor() {
  const { obra = '', data = '', area = '', id = '' } = useParams();
  const [qs] = useSearchParams();
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { contexto, orgAtual } = useAuth();
  const { formularios } = useCadastros();
  const estruturas = useEstruturas(obra);
  const rdoQ = useRdoDia(obra, data);
  const ra = rdoQ.data?.areas.find((x) => x.area_id === area);
  const fluxos = useFluxos();
  const servidor = useRegistrosServidor(ra?.id);
  const { registros: locais, fotos } = useLocais(obra, data);
  const local = locais.find((r) => r.id === id);
  const doServidor = servidor.data?.registros.find((r) => r.id === id);
  const formNovo = (formularios.data ?? []).find((f) => f.id === qs.get('f'));
  const versaoId = local?.formulario_versao_id ?? doServidor?.formulario_versao_id ?? formNovo?.versao?.id;
  const versao = useQuery({ queryKey: ['versao', versaoId], queryFn: () => obterVersao(versaoId!), enabled: Boolean(versaoId) });
  const [editados, setDados] = useState<Dados | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // Dados exibidos: edição em curso > cópia local (pode estar pendente) > servidor > vazio (novo)
  const iniciais: Dados | null = local?.dados ?? doServidor?.dados ?? (formNovo && !servidor.isLoading ? {} : null);
  const dados = editados ?? iniciais;

  const minhasFotos = fotos.filter((f) => f.registro_id === id);
  const anexosServidor = (servidor.data?.anexos ?? []).filter((a) => a.registro_id === id);
  const urls = useQuery({
    queryKey: ['urls', anexosServidor.map((a) => a.id).join()],
    queryFn: () => urlsAssinadas(anexosServidor.filter((a) => a.mime.startsWith('image/')).map((a) => a.storage_path)),
    enabled: anexosServidor.length > 0,
  });

  if (!versao.data || dados === null) {
    if (versao.isError || (!versaoId && !servidor.isLoading && !rdoQ.isLoading)) return <Aviso tipo="erro">{t('registro.naoEncontrado')}</Aviso>;
    return <Carregando texto={t('app.carregando')} />;
  }
  const esquema = versao.data.esquema;
  const editavel = areaEditavel(rdoQ.data?.rdo?.status, ra?.status, fluxoVigente(fluxos.data ?? [], obra, area).modo) && podeNaArea(contexto, orgAtual, obra, area, 'registro.preencher');
  const arquivos: Record<string, ArquivoExibido[]> = {};
  for (const a of anexosServidor) (arquivos[a.campo_chave] ??= []).push({ id: a.id, mime: a.mime, url: urls.data?.[a.storage_path] });
  for (const f of minhasFotos) (arquivos[f.campo] ??= []).push({ id: f.id, mime: f.mime, bytes: f.bytes, pendente: true });
  const contagem = Object.fromEntries(Object.entries(arquivos).map(([k, v]) => [k, v.length]));
  const voltar = `/rdo/${obra}/${data}/area/${area}`;
  const formNome = textoI18n((formularios.data ?? []).find((f) => f.versao?.id === versaoId || f.id === qs.get('f'))?.nome_i18n, i18n.language);

  async function gravarLocal(extra: Partial<Parameters<typeof bancoLocal.registros.put>[0]> = {}) {
    const agora = Date.now();
    await bancoLocal.registros.put({
      id, org: orgAtual!, obra_id: obra, data, area_id: area, formulario_versao_id: versaoId!,
      dados: limparOcultos(esquema, dados!), revisao: local?.revisao ?? doServidor?.revisao ?? 0,
      status: 'pendente', criado_em: local?.criado_em ?? agora, atualizado_em: agora, ...extra,
    });
  }

  async function salvar() {
    setSalvando(true); setErro('');
    const e = validar(esquema, dados!, contagem);
    setErros(Object.fromEntries(e.map((x) => [x.chave, t(`form.erro.${x.mensagem.split(':')[0]}`, { n: x.mensagem.split(':')[1] })])));
    await gravarLocal();
    void sincronizarAgora(qc);
    setSalvando(false);
    if (e.length) { setAviso(t('registro.salvoComPendencias')); window.scrollTo({ top: 0 }); return; }
    nav(voltar);
  }

  async function adicionarArquivo(c: Campo, arquivo: File) {
    setErro('');
    try {
      const { bytes, mime } = await prepararArquivo(arquivo, c.tipo as 'fotos' | 'documentos');
      let pos: GeolocationPosition | undefined;
      if (c.tipo === 'fotos') pos = await new Promise((r) => navigator.geolocation?.getCurrentPosition(r, () => r(undefined), { timeout: 4000, maximumAge: 60000 }) ?? r(undefined));
      // O registro precisa existir no aparelho para a foto ter dono
      if (!local) await gravarLocal();
      await bancoLocal.fotos.put({
        id: crypto.randomUUID(), registro_id: id, org: orgAtual!, obra_id: obra, campo: c.chave, bytes, mime, tamanho: bytes.byteLength,
        latitude: pos?.coords.latitude, longitude: pos?.coords.longitude, capturado_em: Date.now(), status: 'pendente',
      });
      // Relê para confirmar que a foto ficou gravada
      const conferida = (await bancoLocal.fotos.where('registro_id').equals(id).toArray()).some((f) => f.bytes.byteLength === bytes.byteLength);
      if (!conferida) throw new Error(t('registro.fotoNaoGravada'));
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setErro(m === 'arquivoInvalido' ? t('registro.arquivoInvalido') : m === 'arquivoGrande' ? t('registro.arquivoGrande') : mensagemDeErro(e));
    }
  }

  async function removerArquivo(_c: Campo, anexoId: string) {
    if (minhasFotos.some((f) => f.id === anexoId)) { await bancoLocal.fotos.delete(anexoId); return; }
    if (!navigator.onLine) return setErro(t('registro.removerOnline'));
    const r = await supabase.rpc('excluir_anexo', { p_id: anexoId });
    if (r.error) return setErro(mensagemDeErro(r.error));
    await qc.invalidateQueries({ queryKey: ['registros'] });
  }

  async function excluir() {
    setConfirmarExclusao(false);
    if (!local && !doServidor) { await bancoLocal.fotos.where('registro_id').equals(id).delete(); nav(voltar); return; }
    await gravarLocal({ excluir: true });
    void sincronizarAgora(qc);
    nav(voltar);
  }

  async function resolverConflito(manterMeu: boolean) {
    if (!local?.servidor) return;
    if (manterMeu) await bancoLocal.registros.update(id, { status: 'pendente', revisao: local.servidor.revisao, servidor: undefined, erro: undefined });
    else { await bancoLocal.registros.delete(id); setDados(local.servidor.dados); }
    void sincronizarAgora(qc);
  }

  return (
    <div className="space-y-4 pb-24">
      <Link to={voltar} className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('app.voltar')}</Link>
      <div>
        <h1 className="text-2xl font-bold text-marinho">{formNome}</h1>
        <p className="text-xs text-slate-500">{t('registro.versaoFormulario', { n: versao.data.numero })}</p>
      </div>
      {local?.status === 'conflito' && (
        <Aviso tipo="erro">
          {t('registro.conflito')}
          <div className="mt-2 flex flex-wrap gap-2">
            <Botao variante="secundario" onClick={() => void resolverConflito(true)}>{t('registro.manterMinha')}</Botao>
            <Botao variante="secundario" onClick={() => void resolverConflito(false)}>{t('registro.usarServidor')}</Botao>
          </div>
        </Aviso>
      )}
      {local?.status === 'erro' && <Aviso tipo="erro">{t('registro.erroEnvio')}: {local.erro}</Aviso>}
      {!editavel && <Aviso>{t('registro.somenteLeitura')}</Aviso>}
      {aviso && <Aviso>{aviso}</Aviso>}
      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      <RenderizadorFormulario esquema={esquema} dados={dados} aoMudar={setDados} somenteLeitura={!editavel}
        arquivos={arquivos} aoAdicionarArquivo={adicionarArquivo} aoRemoverArquivo={removerArquivo}
        estruturas={estruturas.data ?? []} erros={erros} />

      {editavel && (
        <div className="fixed inset-x-0 bottom-16 z-20 border-t border-slate-200 bg-white/95 p-3 backdrop-blur md:bottom-0 md:left-60">
          <div className="mx-auto flex max-w-5xl gap-2">
            {(local || doServidor) && <Botao variante="secundario" aria-label={t('registro.excluir')} icone={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmarExclusao(true)} />}
            <Botao className="flex-1" icone={<Save className="h-4 w-4" />} carregando={salvando} onClick={() => void salvar()}>{t('app.salvar')}</Botao>
          </div>
        </div>
      )}
      <Modal aberto={confirmarExclusao} titulo={t('registro.excluir')} aoFechar={() => setConfirmarExclusao(false)}
        rodape={<><Botao variante="secundario" onClick={() => setConfirmarExclusao(false)}>{t('app.cancelar')}</Botao><Botao variante="perigo" onClick={() => void excluir()}>{t('registro.excluir')}</Botao></>}>
        <p className="text-sm">{t('registro.excluirAviso')}</p>
      </Modal>
    </div>
  );
}
