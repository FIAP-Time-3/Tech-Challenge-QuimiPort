/*
  Warnings:

  - A unique constraint covering the columns `[codigo]` on the table `CargaQuimicas` will be added. If there are existing duplicate values, this will fail.

*/

ALTER TABLE "CargaQuimicas"
ADD COLUMN "codigo" TEXT GENERATED ALWAYS AS ('CQ-' || lpad("id"::text, 6, '0')) STORED;

CREATE UNIQUE INDEX "CargaQuimicas_codigo_key" ON "CargaQuimicas"("codigo");