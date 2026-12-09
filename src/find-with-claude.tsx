import type { LaunchProps } from "@raycast/api";
import { FindView } from "./components/find-view";

export default function Command(props: LaunchProps<{ arguments: { question?: string } }>) {
  const question = props.arguments.question?.trim() || props.fallbackText?.trim() || "";
  return <FindView query={question} />;
}
