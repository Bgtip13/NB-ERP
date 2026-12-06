'use client';
import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from 'convex/react';
import { useAuthActions } from '@convex-dev/auth/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { Lock, Mail, KeyRound, User, Building2 } from 'lucide-react';

type Mode = 'masuk' | 'aktivasi';

function friendly(e: unknown): string {
  const raw = errorMessage(e);
  if (/InvalidSecret|InvalidAccountId/i.test(raw)) return 'Email atau kata sandi salah.';
  if (/TooManyFailedAttempts/i.test(raw)) return 'Terlalu banyak percobaan gagal. Coba lagi beberapa saat lagi.';
  if (/already exists/i.test(raw)) return 'Akun dengan email ini sudah diaktifkan. Silakan masuk.';
  return raw;
}

export default function LoginPage() {
  const router = useRouter();
  const { signIn } = useAuthActions();
  const info = useQuery(api.company.publicInfo);
  const [mode, setMode] = useState<Mode>('masuk');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setup = info?.needsSetup === true;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const fd = new FormData(e.currentTarget);
    const registering = setup || mode === 'aktivasi';
    if (registering) {
      const pw = String(fd.get('password') || '');
      if (pw !== String(fd.get('password2') || '')) { setError('Konfirmasi kata sandi tidak sama.'); return; }
      fd.delete('password2');
    }
    fd.set('flow', registering ? 'signUp' : 'signIn');
    setBusy(true);
    try {
      await signIn('password', fd);
      router.replace('/');
      router.refresh();
    } catch (err) {
      setError(friendly(err));
    } finally { setBusy(false); }
  }

  const title = setup ? 'Setup Awal Perusahaan' : mode === 'masuk' ? 'Masuk ke NB ERP' : 'Aktivasi Akun';
  const subtitle = setup
    ? 'Buat akun Administrator pertama untuk instalasi ini. Anda memerlukan kode setup dari penyedia layanan.'
    : mode === 'masuk' ? 'Gunakan email dan kata sandi Anda.'
    : 'Gunakan email dan kode aktivasi dari administrator, lalu buat kata sandi.';

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand"><div className="brand-mark">N</div><div><b>NB ERP</b><small>BUSINESS CLOUD</small></div></div>
        {info?.companyName && !setup && <div className="login-company"><Building2 size={14} /> {info.companyName}</div>}
        <h1>{title}</h1>
        <p className="login-sub">{subtitle}</p>
        {info === undefined ? <p className="login-sub">Memuat…</p> : (
          <form onSubmit={submit} autoComplete="on">
            {setup && <label><span><Building2 size={14} /> Nama Perusahaan</span><input name="companyName" required maxLength={160} /></label>}
            {(setup || mode === 'aktivasi') && <label><span><User size={14} /> Nama Lengkap</span><input name="name" required maxLength={120} autoComplete="name" /></label>}
            <label><span><Mail size={14} /> Email</span><input name="email" type="email" required autoComplete="username" /></label>
            {setup && <label><span><KeyRound size={14} /> Kode Setup</span><input name="setupCode" required autoComplete="off" /></label>}
            {!setup && mode === 'aktivasi' && <label><span><KeyRound size={14} /> Kode Aktivasi</span><input name="activationCode" required placeholder="XXXX-XXXX-XXXX" autoComplete="off" /></label>}
            <label><span><Lock size={14} /> Kata Sandi</span><input name="password" type="password" required minLength={mode === 'masuk' && !setup ? 1 : 10} autoComplete={mode === 'masuk' && !setup ? 'current-password' : 'new-password'} /></label>
            {(setup || mode === 'aktivasi') && <>
              <label><span><Lock size={14} /> Ulangi Kata Sandi</span><input name="password2" type="password" required autoComplete="new-password" /></label>
              <p className="login-hint">Minimal 10 karakter, mengandung huruf dan angka.</p>
            </>}
            {error && <div className="login-error" role="alert">{error}</div>}
            <button className="login-submit" disabled={busy}>{busy ? 'Memproses…' : setup ? 'Buat Administrator' : mode === 'masuk' ? 'Masuk' : 'Aktifkan Akun'}</button>
          </form>
        )}
        {!setup && info !== undefined && (
          <button className="login-switch" onClick={() => { setError(''); setMode(mode === 'masuk' ? 'aktivasi' : 'masuk'); }}>
            {mode === 'masuk' ? 'Pertama kali masuk? Aktivasi akun dengan kode dari administrator' : 'Sudah punya akun? Masuk'}
          </button>
        )}
      </div>
    </div>
  );
}
