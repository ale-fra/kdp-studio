CREATE TABLE "kdp_image_studio"."KdpMaze" (
  "id" TEXT NOT NULL,
  "bookId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "KdpMaze_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "KdpMaze_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "kdp_image_studio"."KdpBook"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "KdpMaze_bookId_createdAt_id_idx" ON "kdp_image_studio"."KdpMaze"("bookId", "createdAt", "id");

CREATE TABLE "kdp_image_studio"."KdpMazeVersion" (
  "id" TEXT NOT NULL,
  "mazeId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "sourceName" TEXT NOT NULL,
  "sourceCandidateId" TEXT,
  "engineVersion" TEXT NOT NULL,
  "settings" JSONB NOT NULL,
  "report" JSONB NOT NULL,
  "sourcePath" TEXT NOT NULL,
  "puzzlePath" TEXT NOT NULL,
  "solutionPath" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "KdpMazeVersion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "KdpMazeVersion_mazeId_fkey" FOREIGN KEY ("mazeId") REFERENCES "kdp_image_studio"."KdpMaze"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "KdpMazeVersion_mazeId_version_key" ON "kdp_image_studio"."KdpMazeVersion"("mazeId", "version");
