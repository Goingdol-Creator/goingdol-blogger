import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../../services/supabase';

const EMAIL_KEY = 'goingdol-blogger-email';

function savedEmail(): string {
  try {
    return localStorage.getItem(EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
}

function Login() {
  const [email, setEmail] = useState(savedEmail);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(error.status === 400 ? '이메일 또는 비밀번호가 맞지 않아요.' : '로그인하지 못했어요. 인터넷 연결을 확인해 주세요.');
      setBusy(false);
      return;
    }
    try {
      localStorage.setItem(EMAIL_KEY, email.trim()); // 다음부터는 비밀번호만 입력
    } catch {
      /* 저장이 막혀 있어도 로그인은 된다 */
    }
  }

  return (
    <main className="page login">
      <form className="panel login-card" onSubmit={submit}>
        <h1 className="brand">
          <img src="./icon.svg" alt="" />
          Goingdol <span>Blogger</span>
        </h1>
        <input
          type="email"
          autoComplete="username"
          placeholder="이메일"
          aria-label="이메일"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <input
          type="password"
          autoComplete="current-password"
          placeholder="비밀번호"
          aria-label="비밀번호"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus={!!email}
          required
        />
        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? '확인 중…' : '들어가기'}
        </button>
      </form>
    </main>
  );
}

/** 로그인한 경우에만 앱을 보여 준다. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return null;
  return session ? <>{children}</> : <Login />;
}
