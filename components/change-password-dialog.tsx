'use client';
import { FormEvent, useState } from 'react';
import { useAction } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { Modal } from './modal';

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const change = useAction(api.account.changePassword);
  const [error, setError] = useState(''); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError('');
    const fd = new FormData(e.currentTarget);
    const next = String(fd.get('next')); 
    if (next !== String(fd.get('next2'))) { setError('Konfirmasi kata sandi baru tidak sama.'); return; }
    setBusy(true);
    try { await change({ currentPassword: String(fd.get('current')), newPassword: next }); setDone(true); }
    catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }
  return (
    <Modal title="Ganti Kata Sandi" onClose={onClose}>
      {done ? (<><p>Kata sandi berhasil diganti. Sesi di perangkat lain telah dikeluarkan.</p><div className="ac-actions"><button className="ac-btn primary" onClick={onClose}>Tutup</button></div></>) : (
        <form onSubmit={submit} className="ac-form">
          <label>Kata sandi saat ini<input name="current" type="password" required autoComplete="current-password" /></label>
          <label>Kata sandi baru<input name="next" type="password" required minLength={10} autoComplete="new-password" /></label>
          <label>Ulangi kata sandi baru<input name="next2" type="password" required minLength={10} autoComplete="new-password" /></label>
          <p className="ac-hint">Minimal 10 karakter, mengandung huruf dan angka.</p>
          {error && <div className="ac-error" role="alert">{error}</div>}
          <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Batal</button><button className="ac-btn primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button></div>
        </form>)}
    </Modal>
  );
}
