# SÖYLE & OQY AI — 1-кезең

Бұл жинақ бастапқы `SÖYLE & OQY AI` HTML интерфейсін сақтайды және бірінші кезеңге қажетті Telegram авторизациясын, Firebase тіркеуін, мұғалім панелін, оқушыны қабылдау/қабылдамау/бұғаттау функцияларын қосады.

## Құрылымы

- `index.html` — бастапқы интерфейс + 1-кезеңнің клиенттік логикасы.
- `firebase-config.js` — Firebase Web App конфигурациясы және Telegram bot username.
- `functions/index.js` — Telegram `initData` тексеру, Custom Token беру және мұғалімнің басқару функциялары.
- `firestore.rules` — клиенттен деректерді тікелей өзгертуге тыйым салатын қауіпсіздік ережелері.
- `firebase.json` — Hosting, Functions және Firestore конфигурациясы.

## 1. Firebase Web App конфигурациясы

Firebase Console → Project settings → General → Your apps → Web app бөлімінен конфигурацияны көшіріп, `firebase-config.js` ішіндегі `PASTE_...` мәндерін ауыстырыңыз. `apiKey`, `authDomain`, `projectId`, `messagingSenderId`, `appId` — Web SDK конфигурациясы; Telegram bot token мұнда жазылмайды.

Firebase Authentication қызметін Firebase жобасында қосулы ұстаңыз. Бұл жоба `signInWithCustomToken()` қолданады; email/password провайдерін қосудың қажеті жоқ.

## 2. Мұғалімді алдын ала базаға енгізу

Firestore → `teachers` коллекциясын қолмен жасаңыз. Құжат ID-і — мұғалімнің Telegram сандық ID-і. Құжатта кемінде:

```json
{ "name": "Мұғалімнің аты-жөні" }
```

болуы жеткілікті. Құжат ID-ін username-пен немесе телефонмен алмастырмаңыз. Telegram ID-ді Telegram-дағы өз аккаунтыңыздан сенімді жолмен анықтап алыңыз.

## 3. Telegram bot token-ді сервер құпиясы ретінде сақтау

Жергілікті компьютерде Firebase CLI орнатыңыз және жобаға кіріңіз:

```bash
npm install -g firebase-tools
firebase login
firebase use --add
```

Жобаның түбірінде:

```bash
firebase functions:secrets:set TELEGRAM_BOT_TOKEN
```

CLI сұрағанда BotFather берген токенді енгізіңіз. Токенді `index.html`, `firebase-config.js`, GitHub немесе осы чатқа жазбаңыз.

## 4. Функцияларды орнату және жариялау

Жоба түбірінде:

```bash
cd functions
npm install
cd ..
firebase deploy --only functions,firestore:rules,hosting
```

Cloud Functions жариялау үшін Firebase жобасында Blaze billing жоспары талап етілуі мүмкін. Айлық шығын шектеулерін Firebase/Google Cloud Console-да бақылаңыз.

## 5. Telegram Web App баптау

1. BotFather ішінен боттың Web App доменін HTTPS Hosting доменіне сәйкестендіріңіз.
2. Боттың Menu Button немесе Web App батырмасын сайт URL-іне бағыттаңыз.
3. `firebase-config.js` ішіндегі `TELEGRAM_BOT_USERNAME` мәніне бот username-ін `@` белгісінсіз жазыңыз.
4. Сайтты Telegram ішіндегі осы Web App батырмасымен ашыңыз. Браузерде тікелей ашылған бет Telegram `initData` бермейді.

## 6. Статустардың моделі

- `approvalStatus`: `pending`, `active`, `rejected`.
- `accessStatus`: `allowed`, `blocked`.

Осылай бөлу қабылдану шешімін және уақытша қолжетімділік шектеуін шатастырмайды. `reject` әрекеті `approvalStatus=rejected` және `accessStatus=blocked` орнатады. `block` тек қолжетімділікті шектейді; `unblock` тек бұрын қабылданған оқушыға рұқсат береді.

## 7. Қауіпсіздік

- Telegram `initData` серверде HMAC-SHA-256 арқылы тексеріледі және 24 сағаттан ескі дерек қабылданбайды.
- Мұғалім тек `teachers/{telegramId}` құжаты алдын ала бар болса ғана мұғалім ретінде кіреді.
- Custom Token рөлі серверде беріледі.
- Оқушының статустарын/атын өзгерту тек callable Cloud Functions арқылы жасалады.
- Firestore клиенттік ережелері `students` құжаттарын тікелей өзгертуге тыйым салады.
- Қазіргі 1-кезеңде бастапқы оқу модульдері интерфейсте сақталғанымен, пайдаланушыны басқару мен авторизация жаңартылған. Топтар, тапсырмалар және AI модульдері келесі кезеңдерде Firebase-ке көшіріледі.

## Маңызды

Бұл — 1-кезеңнің іске қосуға арналған бастапқы жинағы. Нақты жариялап, қолданбас бұрын Firebase project ID, Web config, Telegram bot username, мұғалім Telegram ID және bot token дұрыс енгізілгенін тексеріңіз. Bot token-ді чатқа жібермеңіз.
