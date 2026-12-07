# SpeechTrainer — інструкція власника

Актуальна основна адреса: https://speech-trainer-ua.onrender.com/
Резервна: https://anisimovaolga2026.github.io/speech-trainer/
Код: https://github.com/anisimovaolga2026/speech-trainer (main)
Render: https://dashboard.render.com/static/srv-dcbf1pifngtc73btt67g
Supabase: https://supabase.com/dashboard/project/jbmtjzdltottnyuadqog
API: https://jbmtjzdltottnyuadqog.supabase.co

## Доступи
GitHub, Render, Supabase: входь у власні акаунти через їхні офіційні сторінки. Паролі, резервні коди MFA, токени та серверні секрети в архіві відсутні; зберігай їх у менеджері паролів. Публічний ключ і URL клієнта знаходяться у config.mjs; вони не є паролем. Не публікуй service_role або secret key. Користувацькі паролі обробляє Supabase Auth.

## Розгортання
Render Static Site speech-trainer-ua, branch main, Root Directory порожній, Publish Directory dist. Build command:
```bash
mkdir -p dist && cp index.html style.css *.mjs dist/ && cp -r examples dist/
```
Auto-Deploy On Commit. Якщо не запускається, Render → Manual Deploy → Deploy latest commit. Перевір Live і SHA. GitHub Pages використовує GitHub Actions. Старий Render speech-trainer-w4n5 залишено, не видаляй до експорту локальних матеріалів. Обидва сайти підключені до однієї бази.

## Supabase
Проєкт speech-trainer, ref jbmtjzdltottnyuadqog. Схема supabase/schema.sql; застосовано початкову міграцію 20261207165603. Таблиця workspaces, RLS за власником; приватний bucket presentations. SQL запускай лише на новій порожній базі, не повторно на чинній. Authentication → URL Configuration: Site URL основний Render, Redirect URLs основний Render і GitHub Pages. Email/password + підтвердження email. Мінімум 8 символів перевіряється клієнтом; серверний параметр треба звірити. Перевір реєстрацію, reset, два акаунти та RLS перед широким поширенням.

## Використання
Створи проєкт із доповіддю (DOCX/TXT/PDF з текстом або вручну); презентація необов’язкова, PDF для оригінальних слайдів. Матеріали можна замінювати або видаляти. Без доповіді тренування недоступне. Вчи текст 0–100%, відкривай пропуски, перевіряй відтворення, позначай прогрес. Матеріали, назва, копії та видалення зібрані в налаштуваннях проєкту. Тренування має два режими: навчання слайдів і повну репетицію. Запис голосу: окремий слайд — з картки слайда; уся доповідь — увімкни запис перед стартом таймера репетиції. Записи прослуховуються й завантажуються в режимі репетиції. Аудіо тільки локальне, не входить у JSON. Хмарні зміни зберігаються автоматично.

## Резервне копіювання
ZIP репозиторію — копія коду, не бази користувачів. Експортуй проєкти JSON, аудіо завантажуй окремо. Для адміністративної копії бази і Storage використовуй окремі резервні копії Supabase згідно з тарифом. Локальні дані різних доменів не спільні. Не публікуй особисті доповіді та презентації. У репозиторії лише вигаданий приклад.

## Локальний запуск
python -m http.server 8000 → http://localhost:8000/
node --test tests/*.mjs
node --check app.mjs
node --check audio.mjs
npm install && npx playwright install chromium && npm run test:e2e
Для локального режиму без хмари очисти обидва параметри config.mjs лише у власній копії.

## Оновлення та відкат
Зміни в main; перевір GitHub Actions і Render. Для відкату revert проблемного коміту, не перезаписуй історію. Усі функціональні, security та аудіо acceptance-тести наведені в docs/TESTING.md; їх виконання на різних браузерах і акаунтах не підтверджене повністю. MVP, не production-verified.

## Навігація SPA

Використовуй меню Головна, Мої проєкти, Особистий кабінет. Посилання на проєкт має hash `#project/{id}`; доступ визначається поточним локальним або хмарним акаунтом. Для відкату навігації перевірений baseline — коміт `5fdd51d` в історії `main` (раніше резервна гілка `backup/pre-navigation-2026-12-07`); не очищай сховища браузера.
