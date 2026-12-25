import * as api from "./api.gen.js";
import { start } from "@cplieger/ui/pages";
import { screens } from "./screens.js";
import { words } from "./words.js";

start({ name: "Trial library", letter: "T", api, words, screens });
