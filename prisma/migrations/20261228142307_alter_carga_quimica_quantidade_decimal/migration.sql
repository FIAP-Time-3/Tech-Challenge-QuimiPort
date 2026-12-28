/*
  Warnings:

  - You are about to alter the column `quantidade` on the `CargaQuimicas` table. The data in that column could be lost. The data in that column will be cast from `Integer` to `Decimal(12,3)`.
  - Made the column `codigo` on table `CargaQuimicas` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "CargaQuimicas" ALTER COLUMN "quantidade" SET DATA TYPE DECIMAL(12,3),
ALTER COLUMN "codigo" SET NOT NULL;
