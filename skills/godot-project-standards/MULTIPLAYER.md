# Multiplayer

Source: [high-level multiplayer](https://docs.godotengine.org/en/stable/tutorials/networking/high_level_multiplayer.html).

```bash
git grep -nE '@rpc|\.rpc\(|\.rpc_id\(|\[Rpc|set_multiplayer_authority|allow_object_decoding|MultiplayerPeer' -- '*.gd' '*.cs'
```

## The server decides

Every message from a client is untrusted, because a changed client can send anything. Clients send the action the player asked for. The server decides positions, hits, inventory and results.

In each `@rpc("any_peer")` function, check in this order:

1. **Who sent it:** take the player from `multiplayer.get_remote_sender_id()`, never from an argument.
2. **What it holds:** the type and range of each argument.
3. **Whether it is allowed now:** alive, close enough, can pay, not too soon after the last one.

```gdscript
@rpc("any_peer", "call_remote", "reliable")
func request_purchase(item_id: String) -> void:
	if not multiplayer.is_server():
		return
	var buyer: PlayerState = players.get(multiplayer.get_remote_sender_id())
	if buyer == null or not shop.has_item(item_id) or not buyer.can_buy_now():
		return
	shop.sell(item_id, buyer)
```

An `any_peer` function that sets a position, health, money or a score from its arguments is a Critical finding in a competitive game, and High in a cooperative one.

Leave `SceneMultiplayer.allow_object_decoding` off, which is the default. With it on, a message can contain code ([SceneMultiplayer](https://docs.godotengine.org/en/stable/classes/class_scenemultiplayer.html)).

## RPCs that arrive

- Both sides have the same node path. Add nodes that use RPCs with `add_child(node, true)`, which gives them readable names.
- Both sides declare **every** `@rpc` function of the script with the same annotation, including unused ones. Godot compares them all together, so one difference breaks the others, and the error can point at the wrong function. It doesn't compare arguments.
- `@rpc` alone means `@rpc("authority", "call_remote", "reliable")`. Write the mode out.
- Use `reliable` for events, and `unreliable_ordered` for a state that is sent again soon, such as a position.

## Test with real processes

Start a server and at least one client as separate processes, and judge **both** logs as [VERIFICATION.md](VERIFICATION.md) says. An RPC error appears on only one side, and that process still exits 0 (**measured**, [godot-claude-kit](https://github.com/hibi/godot-claude-kit), which has a ready-made harness for this).

Test a client that joins late, one that disappears in the middle of a game, and one that sends nonsense.
