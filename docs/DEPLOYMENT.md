# Deployment: GitHub Pages + Supabase

1. Створи окремий публічний репозиторій `speech-trainer` на GitHub, завантаж вміст пакета в main (включно з `.github`). Не завантажуй особисті документи.
2. Створи окремий Supabase project. У SQL Editor виконай `supabase/schema.sql` один раз у новому проєкті. Перевір RLS і приватність bucket `presentations`.
3. У Project Settings/API скопіюй URL і publishable key (або legacy anon key). НЕ service_role та НЕ secret key. Встав у `config.mjs`, закоміть. Ці публічні параметри не є секретами; доступ контролює RLS.
4. У Authentication увімкни email/password і підтвердження email. Налаштуй мінімальну довжину пароля не менше 8, rate limits, SMTP для реального використання. Site URL і Redirect URLs: https://anisimovaolga2026.github.io/speech-trainer/ (очікувана адреса; перевір після deployment), для локальної перевірки також http://localhost:8000/. Не додавай широкі wildcard без потреби.
5. GitHub → Settings → Pages → Build and deployment → Source → GitHub Actions. Workflow `.github/workflows/pages.yml` запускається при push у main або вручну. Перевір зелений статус обох jobs та URL у deployment environment.
6. Проведи smoke та RLS перевірки за TESTING.md. Не оголошуй production-ready до їх успіху.

Для локального запуску: `python -m http.server 8000`. Для тестів: `node --test tests/*.mjs` (Node 20+). Хмарний режим потребує HTTPS або localhost, чинного URL і ключа. GitHub Pages не є backend і не зберігає паролі.

Оновлення: push в main. Відкат: revert проблемного коміту. Перед зміною схеми зроби резервну копію; schema.sql призначений для первинної інсталяції, не повторної міграції.
