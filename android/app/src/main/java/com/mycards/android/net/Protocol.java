package com.mycards.android.net;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Protocol v1, shared with packages/protocol (TypeScript): the same messages, codes and links. */
public final class Protocol {
    private Protocol() {
    }

    /** Bumped on any incompatible change; hosts refuse other versions. */
    public static final int VERSION = 1;

    /** Table codes: 6 characters with no look-alikes (no 0/O, 1/I/L). */
    public static final String CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    public static final int CODE_LENGTH = 6;

    /** The port a phone hosting nearby play listens on (newline-delimited JSON over TCP). */
    public static final int LAN_PORT = 8642;

    private static final Pattern LINK = Pattern.compile("/t/([A-Za-z0-9-]+)");
    private static final Pattern ADDRESS = Pattern.compile("^([A-Za-z0-9.\\-]+|\\[[0-9a-fA-F:]+\\])(?::(\\d{1,5}))?$");

    public static String normalizeCode(String input) {
        return input.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
    }

    /** The table code in a pasted link (mycards://t/K7Q2XM, https://…/t/K7Q2XM) or a bare code; else null. */
    public static String parseTableCode(String input) {
        if (input == null)
            return null;
        Matcher m = LINK.matcher(input);
        String code = normalizeCode(m.find() ? m.group(1) : input);
        if (code.length() != CODE_LENGTH)
            return null;
        for (char c : code.toCharArray())
            if (CODE_ALPHABET.indexOf(c) < 0)
                return null;
        return code;
    }

    public static String inviteLink(String code) {
        return "mycards://t/" + code;
    }

    /** A nearby host's address: "tcp://host:port", "host:port" or "host" (the default port). */
    public static final class Address {
        public final String host;
        public final int port;

        Address(String host, int port) {
            this.host = host;
            this.port = port;
        }

        @Override
        public String toString() {
            return (host.indexOf(':') >= 0 ? "[" + host + "]" : host) + (port == LAN_PORT ? "" : ":" + port);
        }
    }

    public static Address parseLanAddress(String input) {
        if (input == null)
            return null;
        String s = input.trim();
        if (s.startsWith("tcp://"))
            s = s.substring(6);
        Matcher m = ADDRESS.matcher(s);
        if (!m.matches())
            return null;
        int port = m.group(2) != null ? Integer.parseInt(m.group(2)) : LAN_PORT;
        if (port < 1 || port > 65535)
            return null;
        return new Address(m.group(1).replaceAll("^\\[|\\]$", ""), port);
    }
}
