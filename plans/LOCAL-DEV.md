# Локальный запуск «Я кондитер» — Windows 10, Android, iOS

Короткая версия: приложение на Expo (React Native) запускается на ПК командой `npx expo start`,
на Android и iPhone — через приложение **Expo Go** по QR-коду из терминала.
Windows 10 достаточно для разработки под обе платформы; macOS нужен только для нативной сборки iOS,
и это обходится облачной сборкой EAS.

**Принятое решение по платформам:** первый релиз — только Android. iOS добавим после обкатки
Android-версии, поэтому профили iOS в `eas.json` уже описаны, но сборки под iOS пока не делаем.

---

## 0. Что понадобится

| Компонент | Версия | Зачем |
|---|---|---|
| Node.js LTS | **22.13 или новее** | Expo SDK 58 не работает на более старых версиях, выдаёт явное предупреждение |
| Git for Windows | любая актуальная | версии и пуш на GitHub |
| VS Code | любая актуальная | расширения ESLint, Prettier, Expo Tools |
| Аккаунт expo.dev | бесплатный | облачная сборка и туннель |
| Телефон в той же сети Wi-Fi, что и ПК | — | запуск через Expo Go |

Проверка после установки в `cmd`:

```
node -v
npm -v
git --version
```

Текущее состояние окружения этого проекта: Node v20.20.2 — **ниже требуемого**.
Expo CLI выдаёт предупреждение при каждой установке пакетов, а часть инструментов SDK 58
может работать нестабильно. Перед активной разработкой обновите Node.js до 22 LTS
и заново выполните `npm install`.

---

## 1. Запуск на ПК

```
cd c:\Projects\ya-konditer
npm install
npx expo start
```

Затем нажать `w` — приложение откроется в браузере.

Web-версия нужна для двух вещей: быстро посмотреть вёрстку на большом экране и показать
интерфейс заказчику без установки приложения. Логика, зависящая от нативных модулей
(SQLite, уведомления, камера), на web работает не полностью — проверять её нужно на телефоне.

Полезные варианты запуска:

```
npx expo start -c        # сбросить кэш Metro, если изменения не подхватываются
npx expo start --port 8082   # если порт 8081 занят
```

---

## 2. Android

### Способ А — Expo Go на телефоне (для повседневной разработки)

1. Установить **Expo Go** из Google Play.
2. На ПК: `npx expo start`.
3. В Expo Go нажать «Scan QR code» и навести камеру на QR-код из терминала.

Изменения в коде подхватываются мгновенно, перезапускать приложение не нужно.

### Способ Б — эмулятор на ПК

1. Установить Android Studio, в SDK Manager добавить образ Android 13 или новее.
2. Включить виртуализацию: «Включение компонентов Windows» → Hyper-V / Windows Platform Hypervisor.
3. Создать виртуальное устройство в Device Manager и запустить его.
4. Нажать `a` в терминале Expo.

Эмулятор удобен тем, что показывает приложение так, как его увидит пользователь,
и позволяет проверять разные размеры экрана.

### Способ В — установить приложение на телефон как APK

Нужен, когда требуется проверить работу уведомлений, камеры или SQLite
в условиях, не поддерживаемых Expo Go.

```
npx eas-cli@latest login
npx eas-cli@latest build -p android --profile preview
```

Сборка идёт в облаке Expo и в конце выдаёт ссылку на `.apk` — её можно открыть с телефона
и установить приложение.

Локальная сборка (`npx expo run:android`) требует Android Studio и JDK 17
и нужна только при работе с нативным кодом.

---

## 3. iOS (с Windows 10)

iOS не входит в первый релиз, но проверить интерфейс на iPhone можно в любой момент.

1. Установить **Expo Go** из App Store.
2. На ПК: `npx expo start`.
3. Отсканировать QR **встроенной камерой iPhone** (не через Expo Go) и выбрать «Открыть в Expo Go».

Сборка `.ipa` возможна только в облаке:

```
npx eas-cli@latest build -p ios --profile production
```

- Для установки на устройства и TestFlight нужна подписка Apple Developer Program (99 $ в год).
- Нативная сборка iOS на Windows невозможна принципиально: Xcode существует только для macOS.
- Часть API в Expo Go на iOS урезана. Уведомления и другие нативные модули проверяются
  в development build: `npx eas-cli@latest build -p ios --profile development`.

---

## 4. Типичные проблемы на Windows 10

| Симптом | Причина и решение |
|---|---|
| Предупреждение «Node.js is outdated and unsupported» | Установлена версия ниже 22.13. Обновить Node.js до LTS и выполнить `npm install` заново |
| Телефон не подключается к `exp://192.168.x.x:8081` | Брандмауэр блокирует Node.js. Разрешить Node.js в частных сетях или добавить правило для порта 8081 |
| Wi-Fi с изоляцией клиентов (офис, гостиница, гостевой Wi-Fi) | Запустить туннель: `npx expo start --tunnel`. Медленнее, но работает из любой сети |
| Смартфон и ПК в разных сетях | Тот же туннель, либо подключить телефон по USB и выполнить `adb reverse tcp:8081 tcp:8081` |
| Порт 8081 занят | `npx expo start --port 8082` |
| Metro не видит изменения | `npx expo start -c` |
| Эмулятор Android не стартует | Не включена виртуализация в BIOS или Hyper-V |
| Ошибка «Filename longer than 260 characters» | Включить длинные пути Windows: `git config --system core.longpaths true` и настройка групповых политик |
| Ошибка при `npx expo install` | Не смешивать `yarn` и `npm` в одном проекте; удалить `node_modules` и `package-lock.json`, поставить заново |
| Не проходят тесты: «Cannot find module 'babel-preset-expo'» | `npm install --save-dev babel-preset-expo` |

---

## 5. Ежедневный рабочий цикл

```
npx expo start           # разработка, QR-код для телефона
npm run typecheck        # проверка типов
npm test                 # юнит-тесты домена
npm run lint             # стиль кода
npm run doctor           # проверка зависимостей и конфигурации Expo
```

Перед каждым коммитом достаточно первых трёх команд: они ловят почти все ошибки,
не требующие запуска приложения.

---

## 6. Git и публикация на GitHub

Репозиторий: `https://github.com/Bezruk-OFF/ya-konditer.git`

```
cd c:\Projects\ya-konditer
git init
git branch -M main
git add .
git commit -m "chore: каркас проекта Я кондитер"
git remote add origin https://github.com/Bezruk-OFF/ya-konditer.git
git push -u origin main
```

**Аутентификация.** GitHub не принимает пароль аккаунта. Варианты:

- **Personal Access Token:** github.com → Settings → Developer settings → Tokens (classic) → scope `repo`.
  При `git push` указать логин и вставить токен вместо пароля.
- **GitHub CLI:** установить `gh`, выполнить `gh auth login`, после чего пуш пройдёт без ввода токена.
- **Кэшировать данные доступа:** `git config --global credential.helper manager`.

**Если в удалённом репозитории уже есть README или лицензия:**

```
git pull --rebase origin main --allow-unrelated-histories
git push -u origin main
```

**Если remote настроен на другой URL:**
`git remote set-url origin https://github.com/Bezruk-OFF/ya-konditer.git`

---

## 7. Что не попадает в репозиторий

`node_modules/`, `.expo/`, `dist/`, `web-build/`, файлы `.env*`, папки `android/` и `ios/`,
ключи и сертификаты (`*.jks`, `*.keystore`, `credentials/`).

Папки `android/` и `ios/` держим вне репозитория, пока не появится необходимость править
нативный код: проект собирается из конфигурации `app.json`, а нативные проекты
генерируются автоматически командой `npx expo prebuild`.
