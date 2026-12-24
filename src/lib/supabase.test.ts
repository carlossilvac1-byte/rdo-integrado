import { describe, expect, it } from 'vitest';
import { lerLinkEmail } from './supabase';

const APP = 'https://carlossilvac1-byte.github.io/rdo-integrado/';

describe('lerLinkEmail', () => {
  it('ignora URL comum', () => {
    expect(lerLinkEmail(`${APP}#/rdos`)).toEqual({ link: null, urlLimpa: null });
  });

  it('lê o modelo próprio ?token_hash=&type= e limpa a URL', () => {
    const r = lerLinkEmail(`${APP}?token_hash=abc123&type=email`);
    expect(r.link).toEqual({ tokenHash: 'abc123', tipo: 'email' });
    expect(r.urlLimpa).toBe('/rdo-integrado/#/');
  });

  it('lê o convite do modelo padrão (#access_token) com a marca fluxo=invite', () => {
    const r = lerLinkEmail(`${APP}?fluxo=invite#access_token=AT&expires_in=3600&refresh_token=RT&token_type=bearer&type=invite`);
    expect(r.link).toMatchObject({ accessToken: 'AT', refreshToken: 'RT', tipo: 'invite', fluxo: 'invite' });
    expect(r.urlLimpa).toBe('/rdo-integrado/#/');
  });

  it('lê tokens depois de uma rota do HashRouter', () => {
    const r = lerLinkEmail(`${APP}#/convite#access_token=AT&refresh_token=RT&type=invite`);
    expect(r.link).toMatchObject({ accessToken: 'AT', refreshToken: 'RT', tipo: 'invite' });
  });

  it('mantém o ?code= do PKCE para a biblioteca e remove só a marca', () => {
    const r = lerLinkEmail(`${APP}?fluxo=recovery&code=XYZ`);
    expect(r.link).toEqual({ fluxo: 'recovery' });
    expect(r.urlLimpa).toBe('/rdo-integrado/?code=XYZ#/');
  });

  it('reconhece link vencido', () => {
    const r = lerLinkEmail(`${APP}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`);
    expect(r.link?.erro).toBe('Email link is invalid or has expired');
  });

  it('rejeita tipo desconhecido', () => {
    expect(lerLinkEmail(`${APP}?token_hash=abc&type=hack`).link).toBeNull();
  });
});
