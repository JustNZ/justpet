"""Exercise the real broker's TLS listener, not just module imports."""
import asyncio
import socket
import ssl

from petkit_local.mqtt.broker import start_broker


async def test_real_tls_broker_starts_and_accepts_a_handshake(tmp_path, monkeypatch):
    monkeypatch.setattr("petkit_local.mqtt.broker._get_host_ip", lambda: "127.0.0.1")
    # Reserve two different ephemeral ports before releasing either one.
    with socket.socket() as plain, socket.socket() as secure:
        plain.bind(("127.0.0.1", 0))
        secure.bind(("127.0.0.1", 0))
        plain_port = plain.getsockname()[1]
        secure_port = secure.getsockname()[1]
    broker = await start_broker(
        port=plain_port, tls=True, tls_port=secure_port,
        certfile=str(tmp_path / "broker.crt"), keyfile=str(tmp_path / "broker.key"))
    try:
        # Trust only the generated test certificate; this test is about the
        # actual listener/context startup, including amqtt's method binding.
        ctx = ssl.create_default_context(cafile=str(tmp_path / "broker.crt"))
        ctx.maximum_version = ssl.TLSVersion.TLSv1_2
        reader, writer = await asyncio.wait_for(asyncio.open_connection(
            "127.0.0.1", secure_port, ssl=ctx, server_hostname="127.0.0.1"), 5)
        assert writer.get_extra_info("ssl_object").version() == "TLSv1.2"
        # MQTT 3.1.1 CONNECT, clean session, client id "pk". Getting a CONNACK
        # (accepted or refused by auth) confirms the broker reads through TLS.
        writer.write(b"\x10\x0e\x00\x04MQTT\x04\x02\x00\x3c\x00\x02pk")
        await writer.drain()
        reply = await asyncio.wait_for(reader.readexactly(4), 5)
        assert reply[:2] == b"\x20\x02"
        writer.write(b"\xe0\x00")
        await writer.drain()
        writer.close()
        await writer.wait_closed()
    finally:
        await broker.shutdown()
