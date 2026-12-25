import * as api from "./api.gen.js";
import { start } from "@cplieger/ui/pages";
import { first, links, screens } from "./screens.js";
import { words } from "./words.js";

start({ name: "Trial", letter: "T", api, words, screens, first, links });
