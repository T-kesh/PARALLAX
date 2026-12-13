# Game Direction — Design Foundation 01

**Working identity:** A Living Frontier  
**Genre:** Frontier settlement and realm-building strategy game  
**Campaign structure:** One persistent world, experienced through a structured progression  
**Perspective:** Physical settlement experience combined with regional strategy and tactical warfare  
**Technology:** Phaser 4, TypeScript  
**Web3:** Excluded from the project until explicitly reconsidered.

## 1. The central idea

You begin with almost nothing: a small group of settlers, limited supplies and a piece of unsettled frontier.

You are not simply building houses or commanding armies. You are establishing a community, developing its surroundings, forming relationships with other settlements and gradually shaping the political and military landscape of an entire region.

What begins as a clearing can become a village, a town, a regional power and eventually a realm.

The player should feel that growth.

A settlement should look different after ten hours of development. Its people should have places to work, buildings should have visible purposes, and the surrounding region should reflect the player's decisions.

**The central fantasy is growing from an uncertain frontier founder into the leader of an influential realm.**

## 2. Five design pillars

### I. A world worth inhabiting

The settlement is a physical place, not a menu.

The player can move through it, meet inhabitants, inspect buildings, observe work and interact with the environment.

People are more than population statistics. Buildings are more than resource generators.

### II. Growth that can be seen

Development must have visible consequences.

- Camps become settlements.
- Settlements develop into towns.
- Paths become roads.
- Workplaces become busier.
- New buildings change the skyline.
- More inhabitants create new needs and opportunities.

Progress should be apparent in the world itself.

### III. A world beyond the settlement

The settlement is part of a larger region.

Neighbouring communities have their own identities, resources, interests and relationships. Geography matters. Routes, rivers, forests, mountains and passes influence what is possible.

Exploration, trade, diplomacy and territorial expansion connect the local experience to the wider world.

### IV. Leadership has consequences

The player makes decisions that affect actual people and places.

A shortage of food, a blocked trade route, an unhappy neighbouring settlement or an approaching military threat should create meaningful decisions.

The game should not manufacture difficulty through arbitrary timers. Its challenges should emerge from the systems interacting.

### V. Warfare belongs to the world

Warfare is important, but it is not the entire game.

Conflicts should arise from territorial ambitions, security, resources, rival powers and political relationships.

The player should have reasons to fight, reasons to negotiate and reasons to avoid war.

Military decisions should have consequences beyond the battle screen.

## 3. The three connected experiences

These are different perspectives on one persistent world, not separate game modes.

### Settlement — The human scale

This is the player's physical home and primary point of attachment.

The player explores, builds, manages inhabitants, develops production, handles local problems and interacts with visitors.

The settlement should remain visually relevant throughout the campaign, even as the player's influence grows.

### Region — The strategic scale

This is where the player understands the wider world.

The player explores geography, discovers settlements, establishes routes, manages relationships, expands influence and makes regional decisions.

The regional view should be useful without becoming the default way to experience everything.

### Warfare — The military scale

This is where territorial and political conflicts become military operations.

The existing hex-based geography, pathfinding, intelligence and combat systems may provide the foundation.

Battles should be connected to the persistent campaign. Victory, defeat, casualties, security and territorial consequences must matter.

## 4. Campaign progression

The campaign should have a defined beginning, middle and progression toward a larger ambition.

**Chapter I — Founding**

Establish a viable settlement. Secure food and shelter, organize the first inhabitants, develop the immediate surroundings and establish the first external relationship.

**Chapter II — The Frontier**

Develop the settlement into a town. Discover more of the region, establish trade, improve infrastructure and encounter competing interests.

**Chapter III — Influence**

Become an important regional power. Establish alliances, negotiate agreements, expand territorial influence and respond to political pressure.

**Chapter IV — Conflict**

Face larger threats and rival powers. Organize armies, secure strategic routes, conduct military campaigns and make consequential decisions.

**Chapter V — The Realm**

Consolidate the player's influence. The world should reflect the accumulated consequences of previous decisions.

These chapters are a progression framework, not a commitment to implement all five immediately.

## 5. The core gameplay loop

The intended long-term loop is:

1. Observe the current state of your settlement and region.
2. Identify a need, opportunity or threat.
3. Make a leadership decision.
4. Assign people, resources or military forces.
5. See the decision affect the world.
6. Respond to the resulting consequences.
7. Develop further and extend your influence.

This loop should operate at multiple scales.

A local decision might involve assigning a carpenter to a new building. A regional decision might involve establishing a trade agreement. A military decision might involve defending a road.

They should all feel like expressions of the same leadership fantasy.

## 6. What we are deliberately not building

To protect the game's identity:

- No endless open-world simulation.
- No dynasty or succession system in the initial scope.
- No unnecessary Web3, FHE or blockchain infrastructure.
- No settlement that exists only as a resource-management menu.
- No strategic map that replaces the physical world.
- No disconnected battle simulator.
- No feature added merely because the existing architecture makes it easy.
- No enormous simulation of every inhabitant's private life.

The goal is meaningful depth, not unlimited complexity.

## 7. Technology and existing project assets

The existing project should be treated as a collection of assets to evaluate, not a specification that dictates the game.

**Retain and evaluate:**
- The playable Alder Clearing founding experience.
- Procedural regional geography.
- Terrain and regional identity systems.
- Hex pathfinding and visibility.
- Settlement and resource simulation.
- Army movement and combat.
- Existing visual identity and world-building.

**Refactor where necessary:**
- The oversized strategic scene.
- Duplicated interface systems.
- Save validation and persistence boundaries.
- Scene transitions and shared world state.
- Any systems whose architecture prevents the three experiences from working together.

No major system should be deleted simply because it belongs to the old direction. Equally, no system deserves preservation merely because it took considerable effort to build.

## 8. The first quality standard

A new player should be able to:

- Start with a small group of settlers.
- Become attached to the place they are developing.
- Understand the needs of their inhabitants.
- Make meaningful development decisions.
- Discover a wider world beyond the settlement.
- See a believable path from their small beginning toward something much larger.

If the first few hours cannot make the player care about their settlement and its future, the foundation is not good enough.

## 9. The guiding question

Every major design decision should answer:

**Does this make the player feel more connected to the world they are building and the people, places and powers affected by their leadership?**

If it doesn't, we should question whether it belongs.
