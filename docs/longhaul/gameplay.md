# Long Haul Gameplay

## Goal

Race from one dawn to the next. Each day has a quota of cars to pass. Meet it
before the clock runs out and you carry on into the next day with a larger
quota; fall short and the race ends ("OUT OF TIME").

- Day 1 quota: 200 cars. Every later day: 300 cars (the original's counts).
- A day lasts about 3 min 30 s of play. Last 5 days to earn the trophy.
- In the last 10 seconds a beep sounds every second if the quota is unmet.
- Later days bring faster traffic, spread more widely across the road.

## Traffic

- Every rival you pass reduces the cars-remaining counter by one.
- Every rival that passes you puts one back, until the quota is met. After the
  quota is met, being passed costs nothing and each pass scores a bonus.
- Running into the back of a car drops you behind it with about half its speed
  and a short loss of steering. Cars coming up from behind swerve around you.
- Leaving the tarmac slows the car to roughly a third of top speed.

## The day

| Phase | Share of day (estimate) | Effect |
| ----- | ------------ | ------ |
| Day   | 24% | Full visibility |
| Snow  | 16% | White verges, falling snow, 55% grip: the car slides wide |
| Dusk  | 12% | Red sky |
| Night | 22% | Only tail-lights visible past the headlight wash |
| Fog   | 14% | About 34 segments of visibility |
| Dawn  | 12% | Low sun, leads into the next day |

Phases cross-fade over the last ~5 seconds of each phase. The dashboard bar
shows the whole day coloured by phase, with a marker for "now".

## Controls

- Up / W / X: accelerate. Down / S / Z: brake. Left / Right or A / D: steer.
- Enter or Space: start / retry; pause while racing. P: pause.
- M mute, N music on/off, H / ? help, C credits, Backslash arcade mode, Esc pause then quit.

## Scoring

- 1 point per 10 m travelled.
- 10 points per pass; 25 per pass once the day's quota is met.
- Completing day *n* adds 500 × *n*.

The high score is stored under `arcade.longhaul.highScore`.
