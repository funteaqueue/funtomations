# Створення макросів із ChatGPT

Навичка для **Foundry VTT 14 / dnd5e 6.x**: компактний український інтерфейс, вибір цілей на сцені, кидки Dice So Nice та інтеграція з [Fantik’s Automations](https://github.com/funteaqueue/funtomations).

## Скопіюйте в чат

> Прочитай навичку https://github.com/funteaqueue/funtomations/blob/main/skills/foundry-macros/SKILL.md і потрібні посилання всередині, включно з прикладом Chromatic Orb та довідкою API модуля. Допоможи створити макрос для [назва та опис механіки] під Foundry 14 / dnd5e 6.x. Використай компактний український інтерфейс. Поверни лише готовий JavaScript без JSON. Якщо якесь джерело недоступне, повідом про це.

Додайте свої версії Foundry/dnd5e, установлені модулі й бажану механіку. Посилання дає AI інструкції для цього запиту; воно не встановлює модуль або макрос у ваш світ.

Для двох прикладів на API увімкніть Fantik’s Automations. Без нього ці макроси можуть надіслати лише картку. Midi-QOL для них не потрібен. Якщо використовуєте **Use macros instead**, запускайте макрос лише цим способом, щоб уникнути повторного списання через Midi On Use.

## Файли

- [SKILL.md — основні інструкції](SKILL.md)
- [Scorching Ray](assets/scorching-ray-api.js) — незалежні атаки з окремою карткою для кожної цілі. Майстер може змінити ✓ або × перед застосуванням шкоди.
- [Chromatic Orb з Fantik](assets/chromatic-orb-api.js) — ланцюжок зі стрибками, рішенням після кожної атаки й однією карткою історії.
- [Автономна Chromatic Orb v3.5](assets/chromatic-orb.js) — повні кидки без Fantik.
- [API Fantik’s Automations](references/fantik-automations.md)
- [Продуктивність і аудит макроса](references/performance-and-audit.md)
- [Які приклади використовувати](references/examples.md)
- [ZIP усієї навички](https://github.com/funteaqueue/funtomations/raw/refs/heads/main/skills/foundry-macros-community.zip)

Якщо чат не може відкрити GitHub, прикріпіть файли з ZIP. Довідка описує модуль 0.10.0 зі spellCards API 6 та спільним API для макросів версії 1. Перевіряйте можливості встановленої версії. Після генерації спочатку перевірте макрос на тестовому токені.

## Приклад інтерфейсу

Основна панель й другорядні налаштування за шестернею:

![Основна панель](assets/chromatic-orb-panel.png)

![Відкриті налаштування](assets/chromatic-orb-settings.png)
