# Исправления перед выпуском Arweave-only — 18 декабря 2026

## Область и исходное состояние

Проверена действующая ветка `feat/arweave-only-protocol-20261127`, исходный remote
commit `ab06f2d1d78451533abfa48cfa18dc489df709d4`, tree
`2f8bcbc117143ead876030cd75c5dff6ed40264d`. Локальный исходник
`4c426066d8c5044329015cffd177514a36186437` имеет то же дерево. Изменения готовились
в отдельном worktree; прежние принятые исходники, ZIP и архивные обязательства
сохранены. Main, кошельки, пользовательские архивы и ArNS не изменялись.

Это отчёт об исходнике. Окончательные remote SHA, CI run/attempt, artifact ID,
срок хранения и SHA-256 принятого ZIP фиксируются отдельно после заморозки кода.
Результаты ноябрьского CI не переносятся на декабрьские изменения.

## Подтверждённая ошибка выбора полной версии

Синтетическая воспроизводимая последовательность: новый vault содержит деревья
A и B; более старый содержит только A. Подписанный header новой версии доступен,
но ciphertext не загружается. При вводе существующих слов в чистом браузере
прежний loader автоматически переходил к старой версии. Добавление текущего
дерева C создавало следующий snapshot A+C, без B. Старый on-chain файл не
удалялся, но состав нового полного архива становился неполным без явного выбора.
Все подписи/архивы в воспроизведении синтетические, сеть подменена, внешних
записей и реальных платежей не было.

Исправление прекращает автоматический выбор основы по первому доступному
результату индекса. Существующие слова без выбранного полного архива требуют
явного выбора версии, ID, локальной или файловой копии. Пустой индекс тоже
не разрешает пустой vault. Явно выбранная старая версия остаётся допустимой.

Встроенный выбор в окне сохранения проверяет и расшифровывает полный архив,
оставляя текущий редакторский черновик. При подготовке текущее дерево добавляется
в выбранный vault. Уже открытый HEAD, локальная копия с привязкой digest,
новые только что созданные слова и точное продолжение журналированной операции
сохраняют свои отдельные пути. Изменение cache/session во время загрузки основы
или шифрования прекращает запись устаревшего результата.

Для подготовки из окна сохранения ciphertext сначала фиксируется в журнале
как локальная неподписываемая копия (`cancelled`). Синхронное принятие cache и
session выполняется под существующей блокировкой сохранений; только после него
операция переходит в `prepared`. Отказ выбора, асинхронный callback или сбой
активации не оставляют доступную для подписи ошибочную операцию. Формат журнала,
прежние состояния и вызовы без нового callback сохранены.

## Совместимые обновления зависимостей

| Пакет | Прежние версии в lockfile | Исправленные версии |
| --- | --- | --- |
| DOMPurify, web override | 3.4.18 | 3.5.0 |
| ws 7.x, web и sponsor | 7.5.11 / 7.5.13 | 7.5.14 |
| ws 8.x, web и sponsor | 8.21.0 / 8.22.0 | 8.23.0 |
| Vite, web development/build | 8.1.6 | 8.1.7 |
| sharp, существующий scoped override miniflare | 0.35.4 | 0.35.5 |
| undici, существующий scoped override miniflare | 7.29.1 | 7.30.1 |

Исправления соответствуют опубликованным advisories
[DOMPurify](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) и
[ws](https://github.com/advisories/GHSA-37g9-w4hg-h9qr),
[Vite](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) и
[sharp](https://github.com/advisories/GHSA-wq5f-xc86-pv6w).
Использованы точные overrides и обновлённые lockfiles без `audit fix --force`,
смены major-версий Solana/Turbo/jsPDF/React или отключения audit gate.
Чистый `npm ci --ignore-scripts --no-audit --no-fund` завершился успешно
в обоих приложениях; фактически установленные версии совпали с lockfiles.

Production audit (`--omit=dev --audit-level=high`) после обновления:

| Приложение | Critical | High | Moderate | Low | Exit code |
| --- | ---: | ---: | ---: | ---: | ---: |
| web | 0 | 0 | 11 | 14 | 0 |
| sponsor | 0 | 0 | 2 | 13 | 0 |

Это снимок базы advisories на момент проверки, а не обещание отсутствия любых
уязвимостей. Неблокирующие findings сохранены; mandatory high/critical gate
не ослаблялся. Состав независимого bundle проверяется отдельным build gate.
В фактически собранном графе 340 модулей отсутствуют все 11 пакетов с moderate
findings этого web-аудита; они относятся к зависимостям других путей проекта.
Исправленный DOMPurify присутствует в PDF chunk. Это не отменяет необходимость
сохранять audit и проверять состав каждого нового выпуска.

Полный review промежуточного успешного CI выявил дополнительные tooling
findings: Vite critical, sharp/undici high и агрегированный high miniflare.
Исправление сохраняет miniflare `4.20260730.0` и workerd `1.20260730.1`;
переход на новый major miniflare не требуется для обновления уже существующих
scoped overrides. Vite `8.1.7` требует исправленный Rolldown `~1.1.7`;
при проверке учитывается фактически установленный native binding, а не только
номер Vite. Эта уязвимость относится к доступному по сети development server,
не к статическому JavaScript после сборки.

Оба полных tooling audit в `checks.yml` теперь используют `--audit-level=high`
и `set -o pipefail`, без `continue-on-error`. Поэтому high/critical завершают
весь CI ошибкой, а полный JSON остаётся в evidence. Production gates сохранены.
Существующий release-gate test дополнен отказом принимать пропуск этих шагов.

После чистой повторной установки фактически проверены Vite `8.1.7`, Rolldown
и Linux native binding `1.1.8`, sharp `0.35.5` с librsvg `2.63.2`, undici
`7.30.1`. Все четыре свежих audit завершились с exit 0:

| Набор зависимостей | Critical | High | Moderate | Low |
| --- | ---: | ---: | ---: | ---: |
| web production | 0 | 0 | 11 | 14 |
| web, полный набор | 0 | 0 | 12 | 19 |
| sponsor production | 0 | 0 | 2 | 13 |
| sponsor, полный набор | 0 | 0 | 2 | 13 |

Сборка независимого приложения повторно прошла TypeScript, Vite и проверку
границ: 340 модулей, 8 recovery files. Sponsor typecheck прошёл; реальный
локальный Miniflare/workerd исполнил 32 API runtime сценария с подменёнными
RPC/upload. Native sharp преобразовал синтетический SVG в PNG с исправленным
librsvg. YAML/контракт workflow и существующий permaweb-release suite
**41/41 PASS**. В lockfiles нет добавленных или удалённых package entries;
изменены только целевые зависимости и их платформенные/вспомогательные
компоненты. Установка новых инструментов не подменяет следующий полный CI.

## Подготовка и проверка публикации

Исходный `permaweb-static-release`, `permaweb-accepted-pack` и
`native-publication-review` теперь запрашивают retention 90 дней.
Истёкший исходный ноябрьский artifact этим не восстанавливается. Для нового
пакета необходим новый полный CI именно на release-ветке. Проверки точного
commit/run/attempt/ZIP digest, обязательных steps и module boundary сохранены.

`permaweb:verify` и `permaweb:verify-target` поддерживают явный
`--gateway https://arweave.net` либо другой валидный публичный HTTPS origin.
Raw manifest и файлы проверяются через выбранный шлюз, без скрытого fallback.
Для `--target` файлы проверяются на `sejire.ar.io`, gateway выбирает только
источник manifest. Bytes, SHA, Content-Type, root, fallback и лимиты ответа
проверяются как прежде. Credentials, пути, IP, localhost, query/hash и redirect
на другой ресурс или gateway отклоняются.

## Локальная проверка

- Полный состав root `npm test`: **52 команды прошли**, включая web и sponsor.
  Прямой запуск остановился на ограничении среды `tsx` CLI (`listen EPERM`
  для IPC pipe). Временный runner вне репозитория раскрывает те же npm scripts
  и заменяет только `tsx file.ts` на `node --import tsx file.ts`. Ни исходные
  тесты, ни assertions не менялись. В GitHub обязателен обычный `npm test`.
- `npm run check --prefix apps/sponsor`: PASS.
- `npm run web:build`: PASS, включая TypeScript и independent boundary:
  **10 JS chunks, 340 modules, 8 recovery files**, mandatory service отсутствует.
- `npm run lint --prefix apps/web`: exit 0; существующие предупреждения не
  скрывались и не преобразовывались в успешные assertions.
- Native vault selection: **21/21 PASS**, включая недоступную новую версию,
  явный старый HEAD, пустой индекс, local/file и три точки конфликта подготовки.
- Direct journal/transaction suite: **26/26 PASS**, включая пять новых групп
  non-signable acceptance, асинхронного callback, очереди quote и сбоя записи.
- Совместимость полного backup/finalization: **18/18 PASS**; поиск и
  независимое восстановление: **8/8 PASS** на изменённом loader.
- Native publication, release evidence и host-base: **67/67 PASS**.
- Проверки PDF bundle: **2/2 PASS** после обновления DOMPurify.
- Дополнительная совместимость crypto/backup, Solana upload (20 сценариев)
  и sponsor selftest (46 assertions): PASS, синтетические данные и transport.
- Оба изменённых workflow разобраны YAML parser; целевые retention равны 90.
- Browser JavaScript syntax и Playwright collection: PASS, **99 cases** в
  трёх движках. Это collection, не выполнение. Локальный запуск остановился
  до сценариев из-за отсутствующих browser executables; установка вернула
  HTTP 403 от CDN. Проверки и assertions не отключались; execution требуется
  в GitHub CI, где workflow устанавливает браузеры.

Новые браузерные регрессии проверяют inline выбор полного файла при частичном
индексе, сохранность текущего черновика и всех деревьев/истории, смену слов,
неверный prototype-ключ, конфликт cache во время encryption и замену текущей
локальной копии во время decrypt внутри picker. Полные браузерные прогоны, PDF stress,
OS-isolated decoder и read-only native network acceptance должны пройти в
новом CI. Локальное ограничение конкретного gateway не считается доказательством
его отказа в публичной сети.

### Первый удалённый прогон и исправление тестовой подготовки

[CI 50306284529](https://github.com/azovskaya/sejire_arweave_solana/actions/runs/50306284529)
для первого source `e72e430b4dbcd790c637bfcda3a26feca1d5aa02` прошёл предыдущие
unit/build/compatibility gates, live direct Arweave API/CORS и автономный decoder
в трёх браузерах. Independent browser suite дала **87 PASS / 12 FAIL**: четыре
новых сценария упали во всех трёх движках на одном строгом сравнении текущего
дерева. Этот run не принят, выпускной static artifact в нём не создан.

Причина подтверждена отдельно по коду `loadDraftTree`/`coerceTreeStore` и точному
CI diff: редактор нормализует разреженную публичную fixture в памяти, добавляя
25 значений по умолчанию (3 поля metadata и 11 полей у каждого из двух людей).
Сырой localStorage при отсутствии редактирования остаётся прежним. Поэтому
ожидание сравнивало нормализованное дерево с ненормализованной входной копией.
Удалений или изменений содержательных значений нет; commits и versions
совпадают, нормализация идемпотентна.

Исправление канонизирует **входные** деревья только четырёх новых сценариев до
помещения в браузер. Строгие whole-tree comparisons, точная проверка черновика,
всех остальных деревьев/истории и запрет подписи при конфликте сохранены.
Production code и 87 существующих browser cases этой корректировкой не меняются.
Нужен новый полный CI нового source; частичные результаты первого прогона его
не заменяют.

### Промежуточный полный CI и финальный dependency review

[CI 50308292715](https://github.com/azovskaya/sejire_arweave_solana/actions/runs/50308292715),
attempt 1, для source `5fb6ca55f7f6f020cdb13f56550707b558980b89` завершился
успешно: **83 success**, две разрешённые legacy Solana ступени и failure-only
diagnostics пропущены, других пропусков или failures нет. Independent suite
дала **99/99 PASS**; всего в Playwright summary **394 успешных исполнения**,
включая отдельный повтор wallet regression. PDF stress: **89 файлов, 779
страниц**, findings отсутствуют. OS-isolated recovery: **4/4 PASS**. Каждый
из двух live Arweave gates подтвердил **2/2** gateway без upload.

Production audits: high/critical 0 в обеих частях. Полные audits тогда ещё
были неблокирующими: web critical 1; sponsor high 3. Поэтому зелёный CI не
принят как окончательное release evidence. Исходный ZIP сохранён для истории,
но после описанных обновлений tooling и усиления gates необходим отдельный
новый успешный exact-source CI. Его итог фиксируется отдельно, не изменяя
принятый source commit.

## Что этот этап не доказывает

Реальная wallet-подпись, запись в Arweave, чтение опубликованных bytes,
settlement и работа по новому ArNS Target не выполнялись. Они требуют отдельной
приёмки владельцем по [INDEPENDENT_RELEASE.md](../INDEPENDENT_RELEASE.md).
Неизвестный исход старой операции не разрешает новый платёж или замену архива.
