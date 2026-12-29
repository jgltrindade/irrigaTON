# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: recruiters and developers evaluating this as a portfolio project. They open the panel on a desktop computer, for a few minutes, and must understand what the system does and see it working without anyone explaining it.

Inside the product's own story, the panel is used by whoever runs the irrigation of a large farm: watering or stopping an irrigator or a whole sector in a few clicks, and seeing at a glance what needs attention.

## Product Purpose

IrrigaTON is smart irrigation for a farm with many irrigators and soil sensors (moisture and pH). Simulated devices report readings over MQTT; the backend combines the average moisture of each soil with the Open-Meteo rain forecast and decides, every few seconds, whether to water. People can also water by hand, by sector, or on a schedule.

Success for the panel: in one look a visitor sees the farm alive (readings arriving in real time), what is watering, what needs a person, and can water or stop with one click.

## Positioning

A complete, working integration between systems: IoT devices over MQTT, a .NET API with a decision rule, a weather forecast, schedules, and a real-time Angular panel fed by Server-Sent Events, all running in Docker. The panel is the visible face of that integration.

## Operating Context

- Farm model: sectors (setores) group soils (solos); a person registers each soil and associates at most one irrigator and any number of sensors, and every one of them is optional; a device belongs to at most one soil; each sensor measures either moisture or pH. A soil without an irrigator is only monitored. The rule uses the average of the moisture sensors; pH only informs and warns when out of range.
- Thresholds: each soil may define its own minimum, critical and optional maximum moisture, and its own pH range; otherwise it uses the farm defaults (30%, 15%, no maximum, pH 5.5 to 6.5). The rule uses minimum and critical; the maximum and the pH range only warn. A ready-made crop fills these numbers as a starting point. The rule waters for as long as it takes to reach the minimum plus a margin, and stops for the day at a daily limit per soil. With the irrigator's flow informed, water use is shown in litres per soil and sector. Manual watering takes preset durations (10 s, 30 s, 1 min) up to a configured maximum.
- Schedules run at times of day or in intervals, in the farm time zone (America/Sao_Paulo), optionally skipping when rain is forecast or the soil is already wet.
- Commands travel to devices and come back confirmed, refused, or without answer.
- Screens: Fazenda (overview and quick actions), Solo (detail, chart, history), Agendamentos (schedules), Cadastro (registry of sectors, soils, irrigators, sensors).

## Capabilities and Constraints

- Stack: Angular 22 standalone with signals, served by nginx; .NET 10 API; MySQL; Mosquitto; Docker Compose.
- All data in the demo comes from the simulator (demo farm with 2 sectors, 5 irrigators, 8 moisture sensors, 2 pH sensors).
- Interface language: Brazilian Portuguese.

## Brand Commitments

- Name: IrrigaTON.
- Binding preferences from the owner (2026-12-19): the panel must not look like a costume of the subject (no map, lab, machine or pump-room metaphors), must look like serious, well-finished software, and must feel modern. Craft bar: consumer apps such as weather, health and smart-home apps: friendly, colorful, easy for anyone.
- Rejected directions so far: topographic map, giant-number dark poster, soil-sample lab bench, aerial pivot halftone, industrial pump room; and the earlier stone/soil palette panel.

## Evidence on Hand

- Live demo data from the simulator; real Open-Meteo forecast.
- No real customers, metrics or testimonials: never invent them.

## Product Principles

- Operate fast: water or stop in one or two clicks, from where the irrigator is shown.
- Say what needs a person before anything else.
- Show the system working live: readings, decisions and command confirmations arrive as they happen.
- Status is always icon plus text, never color alone.
