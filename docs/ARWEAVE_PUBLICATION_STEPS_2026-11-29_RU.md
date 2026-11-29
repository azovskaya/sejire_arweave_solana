# SEJIRE: пошаговая публикация 29–30 ноября 2026

Инструкция проверена **29 ноября 2026**. Она относится к принятому исходнику
`ab06f2d1d78451533abfa48cfa18dc489df709d4` и готовому пакету
`sejire-arweave-only-ab06f2d-ready.zip`. Публикуемый код не меняется.

Маршрут: **доступ к имени → подходящий компьютер → точный пакет → native
загрузка → проверка сайта и сохранения → обновление записи имени**.
Загрузку выполняет наш проверенный скрипт на компьютере владельца. Console
используется для существующего имени. Постоянный сервер SEJIRE не требуется.

Актуальность экранов: официальное руководство ar.io описывает Console 4.11.0;
названия Wander сверены с production-кодом версии 1.41.3, commit
`4828cf173ef4b183a442b738ad349148c9edf60f`. Авторизованный экран и установленная
версия владельца ещё не просмотрены. Если названия отличаются, сверяем
скриншот без секретов; не выбираем похожую финансовую операцию наугад.

Официальный ARIO Deploy сейчас использует Turbo SDK. Наш принятый путь —
native Arweave HTTP API и локальный журнал. Поэтому для этого выпуска не
переходим к установке ARIO Deploy или оплате Turbo Credits. На сайте Console
не нужно загружать исходный репозиторий либо ZIP как один файл. [1][2][3]

## Шаг 1. Проверить доступ к уже купленному имени

Откройте **https://console.ar.io/domains/sejire** и войдите прежним аккаунтом.
На вашем прежнем скриншоте выбран Wander; если этот аккаунт уже восстановлен,
разблокируйте расширение и завершите подключение. Восстанавливать его заново
или создавать новый аккаунт без необходимости не нужно.

На странице имени зафиксируйте **Ownership**, **Controllers**, а в **Records** —
строку **@**, её **Target** и **TTL**. Это публичные данные: их можно прислать
скриншотом. Сохраните прежний Target отдельно для возможного возврата версии.

По текущему устройству ArNS право изменения принадлежит Solana-владельцу ANT
или контроллеру. Вход через Arweave может использовать связанный Solana-кошелёк.
Сам факт подключения Wander не доказывает это право. Если имя недоступно для
редактирования или предлагается связать кошелёк, сначала сверяем действующего
владельца. Не покупаем имя повторно и не делаем Transfer/Reassign/Release. [1][4]

**Результат:** известны действительные права на `sejire`, прежние Target и TTL.
Смена записи на этом шаге не выполняется.

## Шаг 2. Выбрать компьютер для одноразовой публикации

На Mac откройте Terminal через Spotlight: **Command + Space → Terminal**.
Выполните:

```sh
sw_vers -productVersion
uname -m
node --version
npm --version
python3 --version
gh --version
```

Вывод этих команд не содержит ключей. Его можно прислать для проверки.

Принятый загрузчик использует **Node 24.22.3**. Официальные бинарные версии
этого выпуска требуют **macOS 13.5 или новее**, для Intel и Apple Silicon.
Если публикация планируется с прежнего Mac на Catalina 10.15 и Node 18,
этот компьютер не подходит для данного загрузчика. Нужен другой современный
Mac или локальный компьютер с Ubuntu 24.04. Ограничение связано с ОС и runtime,
а не с размером сайта. Обход поддержки Catalina в маршрут не входит. [5]

На подходящем Mac:

1. Если нет Node 24.22.3, откройте официальный выпуск:
   https://nodejs.org/en/blog/release/v24.22.3 . Выберите macOS installer
   `node-v24.22.3.pkg`, откройте его и пройдите системную установку. [6]
2. Если `python3 --version` уже работает, не обновляйте Python без причины.
   Если Python отсутствует, официальный раздел установщиков:
   https://www.python.org/downloads/macos/ . Используйте обычный installer;
   последовательность и `Install Certificates.command` описаны в [7].
3. Если GitHub CLI отсутствует, используйте официальный файл
   https://github.com/cli/cli/releases/download/v2.106.0/gh_2.106.0_macOS_universal.pkg .
   Он подтверждён в API релиза 2.106.0; Homebrew для этого пути не обязателен. [8]
4. Откройте новое окно Terminal и повторите команды версий. Ожидаем
   `node --version` → `v24.22.3`.

Не перезаписывайте прежнюю папку `~/sejire_arweave_solana`. Для публикации
ниже используется отдельная папка. Нужен постоянный локальный диск, а не
временный runner. Во время отправки компьютер остаётся включённым и с сетью.

## Шаг 3. Проверить Wander и различать два набора слов

Если расширения нет, откройте **https://www.wander.app/download** и выберите
**For Browser → Chrome**. Переходите в магазин по этой официальной ссылке. [9]

Для существующего разблокированного аккаунта импорт пропускается. Когда
восстановление действительно нужно, в проверенном production-коде маршрут:

**Import an existing account → Recovery phrase → Continue → ввод слов
самим владельцем → Continue → сверка найденного публичного адреса → Yes, import.**

Далее расширение проводит через настройку аккаунта и пароля. Старая статья
Wander использует названия `Add an existing account` и `Seedphrase or Keyfile`;
она не доказывает, что именно эти кнопки будут в установленной сейчас версии. [10]

| Секрет | Для чего нужен | Где вводится |
| --- | --- | --- |
| Слова платёжного кошелька | Восстановить кошелёк и доступ к его средствам | Только самим владельцем в расширении кошелька |
| 12 слов SEJIRE | Расшифровать семейный архив | В SEJIRE или автономном расшифровщике |
| Пароль расширения | Разблокировать локальный кошелёк и разрешить экспорт | В самом расширении |

Слова и пароли не отправляются в чат и не помещаются в публикуемую папку.
Для дальнейшей сверки нужен только публичный Arweave-адрес.

## Шаг 4. Сохранить прежние данные

До обновления откройте старое дерево там, где оно сейчас доступно, и скачайте
имеющуюся зашифрованную резервную копию. Сохраните старые квитанции и файлы
продолжения операций. Слова SEJIRE храните отдельно.

Не очищайте данные браузера и не переустанавливайте расширение ради перехода.
Данные другого origin не переносятся автоматически. Ранее оплаченный архив
`AtwLYx509C9jWIFKUNg7dy1GSgiaDbXVK1YEQbBWfHY` остаётся отдельной незавершённой
операцией; новая публикация сайта и новый тестовый save её не заменяют. [11]

## Шаг 5. Создать отдельную папку и скачать два архива

Команды ниже рассчитаны на обычный Terminal macOS. Выполняйте блоки по порядку;
если блок завершился ошибкой, следующий шаг не запускается автоматически.

```sh
export SEJIRE_PUB_DIR="$HOME/Sejire-publication-20261129-ab06f2d"
mkdir -m 700 "$SEJIRE_PUB_DIR"
```

Если такая папка уже существует после начатой публикации, используем её прежнее
содержимое и журнал. Не удаляем её и не создаём второй платный выпуск.

Скачайте:

1. **Исходники точной версии** — только для запуска проверенного загрузчика:
   https://github.com/azovskaya/sejire_arweave_solana/archive/ab06f2d1d78451533abfa48cfa18dc489df709d4.zip .
   Распакуйте архив, переименуйте полученную папку в `source` и переместите её
   внутрь `Sejire-publication-20261129-ab06f2d`.
2. **Готовый сайт** — файл `sejire-arweave-only-ab06f2d-ready.zip`, приложенный
   к нашему отчёту/чату. Сохраните оригинальный ZIP в Downloads под этим именем.

Проверьте готовый ZIP:

```sh
shasum -a 256 "$HOME/Downloads/sejire-arweave-only-ab06f2d-ready.zip"
```

Ожидаем ровно:

```text
3c38e238d30ab1a4bee718a6bd7bf2969944f17ed9a0d75380d16b86d0d46df6
```

После совпадения распакуйте его в новый каталог:

```sh
unzip "$HOME/Downloads/sejire-arweave-only-ab06f2d-ready.zip" \
  -d "$SEJIRE_PUB_DIR/accepted"
```

Публичная папка — **только `accepted`**. В её корне должны быть `index.html`,
`404.html`, `assets`, `recovery`, manifest/profile/provenance JSON. Всего 41 файл.
`source`, приватный ключ и будущий журнал не являются частью сайта. Файлы в
`accepted` не редактируются. Повторная сборка сайта не нужна.

Содержимое ZIP будет отправлено отдельными native-транзакциями; загрузка ZIP
как одного файла не создаёт сайт. Скрипт затем создаст path manifest 0.2.0:
вход `index.html`, fallback `404.html`, пути к каждому файлу. [11][12]

## Шаг 6. Установить зависимости загрузчика и принять компьютер

```sh
cd "$SEJIRE_PUB_DIR/source"
npm ci --prefix apps/web
npm run test:native-publication
```

Ожидаются **16 успешных синтетических тестов**. Этот целевой запуск нужен для
нового компьютера: проверяются журнал, файловые операции, блокировка и
продолжение после обрывов. Настоящий кошелёк не используется, тесты не платят
AR. Весь прежний CI заново запускать не требуется.

Проверка пакета:

```sh
npm run permaweb:plan -- --release "$SEJIRE_PUB_DIR/accepted"
```

Ожидаем source `ab06f2d…`, профиль `decentralized-direct-arweave`, 41 файл,
`mandatoryBundler: false`, `mandatorySejireService: false`.

Свежая проверка сетевого доступа именно с компьютера владельца:

```sh
node --import ./apps/web/node_modules/tsx/dist/loader.mjs scripts/verify-direct-network.mts
node --import ./apps/web/node_modules/tsx/dist/loader.mjs scripts/verify-native-recovery-network.mts
```

Ожидаем `PASS`, два доступных настроенных узла. Это GET/OPTIONS и получение
контрольного архива: подпись и новая отправка не выполняются. При неуспехе
разбираем конкретную причину до затрат. [11][13]

## Шаг 7. Авторизовать GitHub для проверки исходного CI-пакета

Publisher перед новыми подписями скачивает **исходный CI ZIP**, проверяет его
хеш и сопоставляет с локальным пакетом. Одного готового ZIP на диске недостаточно.
GitHub download-artifact API требует авторизацию; она нужна при выпуске,
а не для работы опубликованного приложения. [14]

```sh
gh auth login --hostname github.com --git-protocol https --web
gh auth status --hostname github.com
```

Войдите в открытом браузере под своим GitHub-аккаунтом и подтвердите доступ
GitHub CLI. Если терминал покажет одноразовый код входа, введите его на странице
этого начатого вами входа. `status` должен показать успешную авторизацию. [15]

Следующая команда получает токен локально и передаёт его непосредственно Node.
Сам токен не печатается. Не добавляйте `set -x`, `echo` токена или `--show-token`.

```sh
GH_TOKEN="$(gh auth token --hostname github.com)" \
SEJIRE_ACCEPTED_DIR="$SEJIRE_PUB_DIR/accepted" \
node --input-type=module <<'NODE'
import { loadNativeRelease } from './scripts/native-permaweb.mjs';
const release = await loadNativeRelease(process.env.SEJIRE_ACCEPTED_DIR, {
  verifyCI: true,
  githubToken: process.env.GH_TOKEN
});
console.log(JSON.stringify({
  status: 'PASS', sourceCommit: release.manifest.sourceCommit,
  files: release.files.length
}, null, 2));
NODE
```

Ожидаем `PASS`, точный source SHA и `files: 41`. Ключ Arweave эта проверка
не читает, в сеть Arweave ничего не отправляет. Исходный CI artifact по
последней проверке имеет срок до **11 декабря 2026, 18:06 по Алматы**. Если
публикация откладывается дальше, готовность artifact проверяется заново. [11][16]

## Шаг 8. Узнать цену и выбрать общий предел расходов

```sh
export NATIVE_ARWEAVE_NODE="https://arweave.net"
NATIVE_MAX_REWARD_WINSTON=0 \
npm run permaweb:quote -- --release "$SEJIRE_PUB_DIR/accepted"
```

На нулевом пределе `withinBudget: false` — ожидаемый результат подготовки,
а не выполненная оплата. Должно быть `writesPerformed: false`.

Последняя известная оценка **29 ноября в 17:53 по Алматы**:
**0.157790849946 AR** за 42 транзакции сайта. Это ориентир. Непосредственно
перед отправкой нужна новая quote, поскольку цена сети меняется. [3][11]

Владелец выбирает общий максимальный расход. Единица ввода — целый winston:
**1 AR = 1 000 000 000 000 winston**. Например, 0.2 AR соответствует
200000000000 winston; это пример пересчёта, а не установленный лимит.

```sh
printf 'Введите выбранный общий лимит выпуска в winston: '
read -r NATIVE_MAX_REWARD_WINSTON
export NATIVE_MAX_REWARD_WINSTON
npm run permaweb:quote -- --release "$SEJIRE_PUB_DIR/accepted"
```

Ожидаем `withinBudget: true` при приемлемой для вас сумме. На AR-кошельке
нужны средства для этой загрузки. Будущее контрольное сохранение дерева и
операция с именем оплачиваются отдельно, их суммы тоже проверяются перед
подписью. Баланс старого промофонда не считается разрешением его расходовать.

Запишите выбранное целое число лимита. Лимит фиксируется на весь выпуск и остаётся тем же при продолжении. После
создания журнала нельзя просто изменить cap и повторить команду. [13]

## Шаг 9. Подготовить локальный ключ Arweave

Для принятого CLI нужен полный JWK обычного локального Arweave-аккаунта.
Путь в проверенном коде Wander:

**Menu → Manage accounts → нужный account → Edit account / Wallet actions →
Export keyfile → Password → Export.**

Перед экспортом сверьте публичный AR-адрес. Скачивается
`arweave-keyfile-АДРЕС.json`. Экспортированный файл содержит приватный ключ;
пароль расширения не превращает сам этот JSON в защищённый паролем архив.
`Wander Connect → Download recovery file` создаёт другой тип файла и для
этого publisher не подходит. [10][17][18]

Подготовьте отдельную папку:

```sh
mkdir -p "$HOME/Sejire-private-keys"
chmod 700 "$HOME/Sejire-private-keys"
```

Самостоятельно переместите экспортированный ключ из Downloads в эту папку
и назовите его `arweave-publisher.json`. Содержимое ключа не открывайте для
копирования в чат; нам нужен только публичный адрес.

```sh
chmod 600 "$HOME/Sejire-private-keys/arweave-publisher.json"
export NATIVE_ARWEAVE_JWK_FILE="$HOME/Sejire-private-keys/arweave-publisher.json"
```

Проверить адрес из выбранного файла, ничего не подписывая:

```sh
SEJIRE_ACCEPTED_DIR="$SEJIRE_PUB_DIR/accepted" \
SEJIRE_JOURNAL_DIR="$SEJIRE_PUB_DIR/journal" \
node --input-type=module <<'NODE'
import { nativeCrypto, localFileSigner } from './scripts/native-permaweb.mjs';
const signer = await localFileSigner(
  process.env.NATIVE_ARWEAVE_JWK_FILE,
  await nativeCrypto(),
  [process.cwd(), process.env.SEJIRE_ACCEPTED_DIR, process.env.SEJIRE_JOURNAL_DIR]
);
console.log(JSON.stringify({ arweaveAddress: signer.address, signingPerformed: false }, null, 2));
NODE
```

Этот фрагмент выполняется только на вашем компьютере. Он выводит публичный
адрес; адрес должен совпасть с выбранным в Wander. Если Export отсутствует,
аккаунт аппаратный/Connect или файл не принят, сначала уточняем тип аккаунта.
Случайный recovery JSON не заменяет полный JWK.

## Шаг 10. Выполнить первую загрузку

**Это первый шаг, который реально подписывает и отправляет транзакции и
может расходовать AR.** Перед ним уже должны быть проверены пакет, адрес,
цена, баланс и выбранный общий предел.

**Отдельного окна Wander на каждый файл не будет.** Скрипт подписывает
локальным JWK в рамках заданного лимита. Решением о начале служит запуск
следующей команды самим владельцем.

Каталог `journal` заранее не создавайте: первый `upload` создаёт его сам.

```sh
NATIVE_UPLOAD_CONFIRM=upload-native-arweave \
GH_TOKEN="$(gh auth token --hostname github.com)" \
npm run deploy:permaweb -- \
  --release "$SEJIRE_PUB_DIR/accepted" \
  --journal "$SEJIRE_PUB_DIR/journal"
```

Скрипт фиксирует намерение и подписанные данные до отправки. Сначала идут
41 файл, а manifest подписывается после подтверждения и чтения всех файлов.
Блоки сети не обязаны подтвердить всё за время одного запуска. [13]

## Шаг 11. Дождаться подтверждений и завершить тот же выпуск

Если результат `AWAITING_CONFIRMATION_OR_DATA` и код завершения 3,
продолжайте прежний журнал. Сначала проверка без новых подписей:

```sh
npm run permaweb:check -- \
  --release "$SEJIRE_PUB_DIR/accepted" \
  --journal "$SEJIRE_PUB_DIR/journal"
```

Команде нужен прежний положительный `NATIVE_MAX_REWARD_WINSTON`. Она читает
сеть и обновляет локальный статус. Если окно Terminal было закрыто, **перед
check/resume/replay** восстановите окружение:

```sh
export SEJIRE_PUB_DIR="$HOME/Sejire-publication-20261129-ab06f2d"
cd "$SEJIRE_PUB_DIR/source"
export NATIVE_ARWEAVE_NODE="https://arweave.net"
export NATIVE_ARWEAVE_JWK_FILE="$HOME/Sejire-private-keys/arweave-publisher.json"
printf 'Введите прежний лимит этого журнала в winston: '
read -r NATIVE_MAX_REWARD_WINSTON
export NATIVE_MAX_REWARD_WINSTON
```

Предел берётся из записей или исходного журнала; новый предел не выбирается.
Переменная с путём к ключу нужна для `resume`; `check` и `replay` сам ключ
не читают. `gh auth status --hostname github.com` проверяет сохранённый вход
GitHub, если предстоит `resume`.

Если подтверждены файлы **41/42**, но `manifestId: null`, нужен `resume`:

```sh
NATIVE_UPLOAD_CONFIRM=upload-native-arweave \
GH_TOKEN="$(gh auth token --hostname github.com)" \
npm run permaweb:resume -- \
  --release "$SEJIRE_PUB_DIR/accepted" \
  --journal "$SEJIRE_PUB_DIR/journal"
```

Для `resume` также нужны тот же AR-ключ и cap. Он может подписать оставшиеся
файлы/manifest, поэтому это разрешённое владельцем продолжение отправки.
Один `check` никогда не создаст недостающий manifest.

При подтверждённой необходимости повторить доставку уже подписанных данных:

```sh
NATIVE_UPLOAD_CONFIRM=upload-native-arweave \
npm run permaweb:replay -- \
  --release "$SEJIRE_PUB_DIR/accepted" \
  --journal "$SEJIRE_PUB_DIR/journal"
```

`replay` отправляет прежние подписанные bytes, не требует ключа/GitHub и не
создаёт новую подпись. Это сетевые POST, а не режим только чтения. После него
проверяют тот же журнал. При неизвестном результате подписи или budget error
сначала разбирают журнал, не удаляют его и не повторяют новый `upload`.

Продолжать к смене имени можно после:

```json
{
  "status": "NATIVE_TRANSACTIONS_VERIFIED",
  "confirmedAndVerified": 42,
  "totalTransactions": 42,
  "manifestId": "полученный идентификатор из 43 символов"
}
```

Не устанавливайте срок ожидания по одному таймеру: проверяются реальные
подтверждения и bytes. Сохраните полученный manifest ID. [13]

## Шаг 12. Проверить опубликованный сайт до переключения имени

Скопируйте реальный manifest ID в переменную (без URL и пробелов):

```sh
printf 'Введите полученный manifest ID: '
read -r SEJIRE_MANIFEST_ID
export SEJIRE_MANIFEST_ID
npm run permaweb:verify -- \
  --manifest "$SEJIRE_MANIFEST_ID" \
  --release "$SEJIRE_PUB_DIR/accepted"
```

Ожидаем `PASS`, `files: 41`, `entrypointVerified: true`,
`fallbackVerified: true`, `browserContentTypesVerified: true`.

Откройте в браузере адрес вида
`https://turbo-gateway.com/ПОЛУЧЕННЫЙ_MANIFEST_ID/`.
Это используемый verifier gateway для чтения Arweave; оплата Turbo или его
upload API здесь не используются. Дополнительный путь чтения:
`https://arweave.net/ПОЛУЧЕННЫЙ_MANIFEST_ID/`.

Проверьте главную, редактор, русский/казахский/английский интерфейс, PDF и
`#/restore`. По адресу `recovery/recovery.html` должен открываться автономный
расшифровщик. Успех verifier подтверждает files/MIME/path, а не заменяет
ручную проверку настоящего кошелька. [11][12][19]

## Шаг 13. Выполнить одно настоящее сохранение и восстановление

Для проверки создайте небольшую вымышленную семью, а не новый платёж за
прежний незавершённый архив. В русском интерфейсе принятого приложения:

1. **Создать моё древо**; добавьте несколько людей и связей. Сделайте изменение,
   чтобы при восстановлении проверить историю. Если проверяется несколько
   деревьев одного vault, подготовьте их до архивации.
2. **Сохранить → Создать 12 слов SEJIRE → Я записал(а) → повторить слова → Далее**.
3. **Подготовить зашифрованную копию**.
4. **Скачать комплект восстановления**; сохраните файл отдельно.
5. **Подключить кошелёк и узнать цену**; сверьте AR-адрес и цену именно архива.
6. **Подписать и отправить**; на этом браузерном шаге подтверждение выполняется
   настоящим расширением кошелька. Это отдельный расход от публикации сайта.
7. Дождитесь **Подтверждено и проверено**. Сохраните ID архива, данные транзакции
   и обновлённый комплект восстановления.
8. В отдельном чистом контексте браузера откройте ту же новую версию сайта:
   **Открыть по 12 словам**; введите слова SEJIRE и известный ID именно архива,
   затем **Открыть архив**. Для восстановления расширение кошелька не требуется.
9. Сравните людей, связи, деревья и историю. Отдельно восстановите локальный
   комплект через сохранённый автономный расшифровщик без сети.

Слова для теста остаются у владельца. ID архива отличается от manifest ID
сайта. Поиск только по словам зависит от обновления индекса: отсутствие
результата поиска не разрешает создавать новый платёж. Для приёмки есть
прямой ID и локальный комплект. [11][20]

## Шаг 14. Обновить запись `sejire`

Вернитесь на **https://console.ar.io/domains/sejire**.
В **Records** нажмите карандаш у **@**. В **Target (Arweave TX ID)** вставьте
новый manifest ID сайта. **Cache time / TTL** оставьте прежним. Нажмите
**Save**, проверьте стоимость и подпишите правильным owner/controller.

Для выбранного пути без credits используем собственную SOL-комиссию владельца
или контроллера; `Pay with credits instead` ведёт через Turbo. Если SOL
недостаточно, сначала решаем это с конкретным кошельком. Убедитесь, что Console
подтвердила запись в сети, затем нажмите **Visit**. [1]

Значением Target является **manifest ID сайта**, а не ZIP hash, source SHA,
ID `index.html` или ID тестового семейного архива.

## Шаг 15. Проверить `sejire.ar.io` и сохранить результат

Если открыто новое окно Terminal, восстановите `SEJIRE_PUB_DIR`, выполните
`cd "$SEJIRE_PUB_DIR/source"` и повторно задайте **сохранённый**
`SEJIRE_MANIFEST_ID` через ввод из шага 12. Новый manifest для этого не создаётся.

```sh
npm run permaweb:verify-target -- \
  --manifest "$SEJIRE_MANIFEST_ID" \
  --release "$SEJIRE_PUB_DIR/accepted"
```

Ожидается `PASS`. Отдельно откройте **https://sejire.ar.io/**, обновите страницу
и проверьте редактор и восстановление контрольного архива по известному ID.
Сверьте запись в Console с тем же manifest. Проверка публичных bytes не
подменяет подтверждение права/записи имени.

Если пока видна прежняя версия, учитываем прежний TTL и кэши, повторяем
чтение. Новая загрузка файлов ради сброса кэша не требуется. Не обещаем
обновление всех шлюзов за фиксированное число секунд.

Сохраните готовый ZIP, исходник, старый/новый manifest IDs, журнал, cap,
публичные результаты проверок, ID тестового архива и recovery kit. Приватный
ключ и слова хранятся отдельно. Каталог журнала не удаляется после обрыва.
При необходимости исправления публикуется новая версия; прежние файлы
остаются в Arweave, а запись имени можно направить на проверенную версию. [4][19]

## Какие адреса будут доступны

| Назначение | Адрес после завершения |
| --- | --- |
| Публичный сайт | https://sejire.ar.io/ |
| Описание протокола | https://sejire.ar.io/#/protocol |
| Восстановление | https://sejire.ar.io/#/restore |
| Автономный расшифровщик | https://sejire.ar.io/recovery/recovery.html |
| Управление именем | https://console.ar.io/domains/sejire |
| Конкретная версия без ArNS | gateway URL с сохранённым manifest ID |

В этом выпуске пользователь платит за новое хранение в AR. SOL checkout,
общий промокод и серверная парольная админка не входят в принятый профиль.
Прежние `#/admin` и `#/fund-admin` открывают объяснение протокола. Solana
остаётся отдельной зависимостью управления существующим ArNS-именем. [4][11]

## Если продолжаем завтра, 30 ноября

Продолжаем с той же папкой, исходником, пакетом и журналом. Перед первой новой
подписью повторяем quote, проверку баланса и exact-CI preflight. Если операции
уже подписаны, восстанавливаем их состояние; новый выпуск не создаём.
Новые данные цены завтра заранее не обещаются.

## С чего начать сейчас

Выполните **шаг 1** и **команды версий из шага 2**. Для продолжения нужны
публичный скриншот имени и вывод версий компьютера. Пока не требуется
экспортировать ключ или запускать платную команду.

## Проверенные источники

1. [Console, актуальное руководство 4.11.0](https://docs.ar.io/build/guides/working-with-arns/buy-manage-arns-console/).
2. [ARIO Deploy и его Turbo SDK](https://docs.ar.io/build/guides/hosting-decentralised-apps/deploying-with-ario-deploy/).
3. [Arweave native HTTP API, цена/транзакции/chunks](https://docs.arweave.org/developers/arweave-node-server/http-api).
4. [Текущее устройство ArNS](https://docs.ar.io/learn/arns).
5. [Платформы именно Node v24.22.3](https://github.com/nodejs/node/blob/v24.22.3/BUILDING.md).
6. [Официальный Node 24.22.3](https://nodejs.org/en/blog/release/v24.22.3).
7. [Официальная установка Python на Mac](https://docs.python.org/3/using/mac.html).
8. [GitHub CLI 2.106.0](https://github.com/cli/cli/releases/tag/v2.106.0), [метаданные всех assets](https://api.github.com/repos/cli/cli/releases/tags/v2.106.0).
9. [Официальная загрузка Wander](https://www.wander.app/download).
10. [Wander production 4828cf1](https://github.com/wanderwallet/Wander/tree/4828cf173ef4b183a442b738ad349148c9edf60f): [welcome](https://github.com/wanderwallet/Wander/blob/4828cf173ef4b183a442b738ad349148c9edf60f/src/routes/welcome/index.tsx), [import options](https://github.com/wanderwallet/Wander/blob/4828cf173ef4b183a442b738ad349148c9edf60f/src/routes/welcome/load/options.tsx), [menu](https://github.com/wanderwallet/Wander/blob/4828cf173ef4b183a442b738ad349148c9edf60f/src/routes/popup/settings/index.tsx), [экспорт](https://github.com/wanderwallet/Wander/blob/4828cf173ef4b183a442b738ad349148c9edf60f/src/routes/popup/settings/wallets/%5Baddress%5D/export.tsx), [формат файла](https://github.com/wanderwallet/Wander/blob/4828cf173ef4b183a442b738ad349148c9edf60f/src/utils/file.ts).
11. [Состояние принятого выпуска от 29 ноября](verification/2026-11-29-arweave-only-resume.md), [процедура](INDEPENDENT_RELEASE.md), [действующий протокол](PROTOCOL.md).
12. [Path manifests 0.2.0](https://docs.ar.io/build/upload/manifests).
13. [Точный native publisher](https://github.com/azovskaya/sejire_arweave_solana/blob/ab06f2d1d78451533abfa48cfa18dc489df709d4/scripts/native-permaweb.mjs).
14. [GitHub download-artifact auth](https://docs.github.com/en/rest/actions/artifacts#download-an-artifact).
15. [GitHub CLI browser login](https://cli.github.com/manual/gh_auth_login).
16. [GitHub CLI auth status](https://cli.github.com/manual/gh_auth_status), [auth token](https://cli.github.com/manual/gh_auth_token).
17. [Что такое JWK keyfile](https://www.wander.app/help/what-is-a-json-keyfile).
18. [Чем отличается Wander Connect recovery file](https://www.wander.app/help/what-is-a-wander-connect-recovery-file).
19. [Проверка публичных bytes и MIME](https://github.com/azovskaya/sejire_arweave_solana/blob/ab06f2d1d78451533abfa48cfa18dc489df709d4/scripts/verify-arns-published.mjs).
20. [Точные подписи интерфейса SEJIRE](https://github.com/azovskaya/sejire_arweave_solana/blob/ab06f2d1d78451533abfa48cfa18dc489df709d4/apps/web/src/lib/independentMessages.ts), [экран новых слов](https://github.com/azovskaya/sejire_arweave_solana/blob/ab06f2d1d78451533abfa48cfa18dc489df709d4/apps/web/src/components/PublishSeedModal.independent.tsx).

Этот документ — инструкция. Он не является свидетельством уже выполненной
публикации, расхода или изменения ArNS. В ходе его подготовки аккаунты и
ключи владельца не открывались, подписи и сетевые записи не выполнялись.
