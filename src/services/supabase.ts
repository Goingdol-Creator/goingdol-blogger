import { createClient } from '@supabase/supabase-js';

// Goingdol-todo와 같은 Supabase 프로젝트의 로그인만 빌려 쓴다. 사진과 글은 보내지 않는다.
// 공개되어도 되는 publishable key다.
export const supabase = createClient('https://pdmgoddpjwhxofmnmfvh.supabase.co', 'sb_publishable_CqzUz0lOKiLE0GX_33wFHg_4y9zsLGx');
