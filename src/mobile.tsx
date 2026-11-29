import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { FieldApp } from "./components/field/field-app";
import "./styles.css";

const root = document.getElementById("root");
if (root) createRoot(root).render(<StrictMode><FieldApp /></StrictMode>);
