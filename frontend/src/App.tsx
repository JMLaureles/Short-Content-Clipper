import { useEffect, useState } from "react";
import { api } from "./api";
import { SettingsModal } from "./components/SettingsModal";
import { EditorPage } from "./pages/EditorPage";
import { CaptionParityFixture } from "./pages/CaptionParityFixture";
import { HomePage } from "./pages/HomePage";
import { ProcessingPage } from "./pages/ProcessingPage";
import type { JobModel, ProjectModel, SettingsStatus } from "./types";

type Route =
  | { view: "home" }
  | { view: "processing"; projectId: string; projectTitle: string; jobId: string }
  | { view: "editor"; projectId: string };

const isCaptionParityFixture =
  import.meta.env.DEV &&
  new URLSearchParams(window.location.search).has("caption-parity");

export default function App() {
  const [route, setRoute] = useState<Route>({ view: "home" });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<SettingsStatus | null>(null);

  useEffect(() => {
    if (isCaptionParityFixture) return;
    api
      .getSettingsStatus()
      .then(setSettings)
      .catch(() => {});
  }, []);

  if (isCaptionParityFixture) return <CaptionParityFixture />;

  const handleProjectStarted = (project: ProjectModel, job: JobModel) => {
    setRoute({
      view: "processing",
      projectId: project.id,
      projectTitle: project.title,
      jobId: job.id,
    });
  };

  const handleOpenProject = async (projectId: string) => {
    try {
      const detail = await api.getProject(projectId);
      if (
        detail.latest_job &&
        (detail.latest_job.status === "running" || detail.latest_job.status === "queued") &&
        detail.latest_job.kind !== "export"
      ) {
        setRoute({
          view: "processing",
          projectId,
          projectTitle: detail.project.title,
          jobId: detail.latest_job.id,
        });
      } else {
        setRoute({ view: "editor", projectId });
      }
    } catch {
      setRoute({ view: "editor", projectId });
    }
  };

  return (
    <>
      {route.view === "home" && (
        <HomePage
          settings={settings}
          onOpenSettings={() => setSettingsOpen(true)}
          onProjectStarted={handleProjectStarted}
          onOpenProject={(id) => void handleOpenProject(id)}
        />
      )}

      {route.view === "processing" && (
        <ProcessingPage
          projectTitle={route.projectTitle}
          projectId={route.projectId}
          jobId={route.jobId}
          onCompleted={() => setRoute({ view: "editor", projectId: route.projectId })}
          onJobStarted={(job) =>
            setRoute({
              view: "processing",
              projectId: route.projectId,
              projectTitle: route.projectTitle,
              jobId: job.id,
            })
          }
          onBack={() => setRoute({ view: "home" })}
        />
      )}

      {route.view === "editor" && (
        <EditorPage
          projectId={route.projectId}
          onBack={() => setRoute({ view: "home" })}
          onOpenSettings={() => setSettingsOpen(true)}
          onStartReanalyze={(projectTitle, jobId) =>
            setRoute({
              view: "processing",
              projectId: route.projectId,
              projectTitle,
              jobId,
            })
          }
        />
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onUpdated={(s) => setSettings(s)}
      />
    </>
  );
}
